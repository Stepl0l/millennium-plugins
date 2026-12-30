-- Copies Steam's screenshots into Pictures\Steam Screenshots\<Game>. Only ever adds files:
-- originals are never touched, and a copy that already exists (perhaps edited) is never replaced.
local fs = require("fs")
local millennium = require("millennium")
local utils = require("utils")
local backup = require("backup")

local M = {}
local SPARE_BYTES = 200 * 1024 ^ 2
local RECENT_SECONDS = 120
local TYPES = { jpg = true, jpeg = true, png = true, avif = true }

local function trim(path)
    return (path:gsub("/", "\\"):gsub("\\+$", ""))
end

function M.root()
    local pictures = trim(assert(utils.getenv("USERPROFILE"), "no user profile")) .. "\\Pictures"
    local cloud = trim(utils.getenv("OneDrive") or "")
    -- OneDrive can take over the Pictures folder.
    if not fs.is_directory(pictures) and cloud ~= "" and fs.is_directory(cloud .. "\\Pictures") then
        pictures = cloud .. "\\Pictures"
    end
    return pictures .. "\\Steam Screenshots"
end

local function remote(account)
    if type(account) ~= "string" or not account:match("^%d+$") then error("failed", 0) end
    return trim(millennium.steam_path()) .. "\\userdata\\" .. account .. "\\760\\remote"
end

-- "20261221075547_1.jpg" becomes "2026-12-21 07-55-47.jpg", and "_2" gets " (2)".
local function read_name(name)
    local y, mo, d, h, mi, s, n, ext = name:match("^(%d%d%d%d)(%d%d)(%d%d)(%d%d)(%d%d)(%d%d)_(%d+)%.(%w+)$")
    if not y or not TYPES[ext:lower()] then return nil end
    local copy = string.format("%s-%s-%s %s-%s-%s%s.%s", y, mo, d, h, mi, s, n == "1" and "" or " (" .. n .. ")", ext:lower())
    return copy, os.time({ year = y, month = mo, day = d, hour = h, min = mi, sec = s })
end

local function folder_name(name, id)
    name = name:gsub('[%c<>:"/\\|?*]', " "):gsub("[™®©]", ""):gsub("%s+", " "):gsub("^%s+", ""):gsub("[%s.]+$", "")
    local device = name:upper():match("^[^.]*")
    if name == "" or #name > 150 or device:match("^COM%d$") or device:match("^LPT%d$")
        or device == "CON" or device == "PRN" or device == "AUX" or device == "NUL" then
        return "Game " .. id
    end
    return name
end

local function pictures_of(account, id)
    local dir = remote(account) .. "\\" .. id .. "\\screenshots"
    local found, newest = {}, 0
    for _, entry in ipairs(fs.is_directory(dir) and fs.list(dir) or {}) do
        local copy, taken = read_name(entry.name)
        if copy and not entry.is_directory then
            found[#found + 1] = { path = dir .. "\\" .. entry.name, copy = copy, taken = taken, size = entry.size }
            if taken > newest then newest = taken end
        end
    end
    return found, newest
end

-- Ids are text because non-Steam games use ids too large for a Lua number.
function M.games(account)
    local ids, dir = {}, remote(account)
    for _, entry in ipairs(fs.is_directory(dir) and fs.list(dir) or {}) do
        if entry.is_directory and entry.name:match("^%d+$") and #(pictures_of(account, entry.name)) > 0 then
            ids[#ids + 1] = entry.name
        end
    end
    return ids
end

-- Copies one game's screenshots: all of them, or only those taken around the newest one, so that
-- copies the user has deleted do not come back with every new screenshot.
function M.copy(account, id, name, only_recent)
    if type(id) ~= "string" or not id:match("^%d+$") or #id > 20 or type(name) ~= "string" then error("failed", 0) end
    local pictures, newest = pictures_of(account, id)
    local root = M.root()
    local folder = root .. "\\" .. folder_name(name, id)
    local copied = 0
    for _, picture in ipairs(pictures) do
        local target = folder .. "\\" .. picture.copy
        if (not only_recent or newest - picture.taken <= RECENT_SECONDS) and not fs.exists(target) then
            backup.make_folder(folder)
            local space = fs.space_info(folder)
            if space and space.available < SPARE_BYTES then error("no-space", 0) end
            local partial = target .. ".partial"
            if fs.exists(partial) then fs.remove(partial) end
            local size = fs.file_size(picture.path)
            local ok = fs.copy(picture.path, partial) and size and size > 0
                and fs.file_size(partial) == size and fs.file_size(picture.path) == size
            if not ok or not fs.rename(partial, target) then
                fs.remove(partial)
                error("failed", 0)
            end
            copied = copied + 1
        end
    end
    return copied
end

-- Whether one screenshot (by its file name in Steam) has a copy that is the same, byte for byte.
function M.is_copied(account, id, name, file)
    if type(id) ~= "string" or not id:match("^%d+$") or #id > 20 or type(name) ~= "string" or type(file) ~= "string" then
        return false
    end
    local copy = read_name(file)
    if not copy then return false end
    local original = io.open(remote(account) .. "\\" .. id .. "\\screenshots\\" .. file, "rb")
    local copied = io.open(M.root() .. "\\" .. folder_name(name, id) .. "\\" .. copy, "rb")
    local a, b = original and original:read("*a"), copied and copied:read("*a")
    if original then original:close() end
    if copied then copied:close() end
    return a ~= nil and #a > 0 and a == b
end

return M

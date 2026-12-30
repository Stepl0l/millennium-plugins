-- Keeps each account's record in "Documents\Steam Achievement Alert", with one older copy beside it.
local fs = require("fs")
local safe_json = require("safe_json")
local utils = require("utils")

local M = {}
local MAX_BYTES = 16 * 1024 ^ 2

local function trim(path)
    return (path:gsub("/", "\\"):gsub("\\+$", ""))
end

function M.root()
    local documents = trim(assert(utils.getenv("USERPROFILE"), "no user profile")) .. "\\Documents"
    local cloud = trim(utils.getenv("OneDrive") or "")
    -- OneDrive can take over the Documents folder.
    if not fs.is_directory(documents) and cloud ~= "" and fs.is_directory(cloud .. "\\Documents") then
        documents = cloud .. "\\Documents"
    end
    return documents .. "\\Steam Achievement Alert"
end

local function file(account)
    if type(account) ~= "string" or not account:match("^%d+$") or #account > 12 then error("invalid", 0) end
    return M.root() .. "\\" .. account .. ".json"
end

-- True for a whole record. Control characters mean damage, and JavaScript would refuse them.
local function is_record(text)
    if type(text) ~= "string" or #text > MAX_BYTES or text:find("[%z\1-\8\11\12\14-\31]") then return false end
    local data = safe_json.decode(text)
    return data ~= nil and type(data.games) == "table" and type(data.alerts) == "table"
end

-- Returns "none", "good" or "damaged", and the text. Raises "unreadable" if a file is there but will not open.
local function read(path)
    if not fs.exists(path) then return "none" end
    local text = utils.read_file(path)
    if type(text) ~= "string" then error("unreadable", 0) end
    return is_record(text) and "good" or "damaged", text
end

-- Returns a code and the record's text: "ok", "restored" (from the older copy), "none" or "damaged".
function M.load(account)
    local path = file(account)
    local state, text = read(path)
    if state == "good" then return "ok", text end
    local older, older_text = read(path .. ".bak")
    if older == "good" then return "restored", older_text end
    return (state == "damaged" or older == "damaged") and "damaged" or "none"
end

function M.save(account, text)
    local path = file(account)
    if not is_record(text) then error("invalid", 0) end
    local state = read(path)
    fs.create_directories(M.root())
    if not fs.is_directory(M.root()) then error("no-folder", 0) end
    -- The new file is complete and checked before it takes the old one's place.
    local spare = path .. ".new"
    if not utils.write_file(spare, text) or utils.read_file(spare) ~= text then error("failed", 0) end
    if state == "good" and not fs.rename(path, path .. ".bak") then error("failed", 0) end
    if state == "damaged" and not fs.rename(path, path .. ".damaged") then error("failed", 0) end
    if not fs.rename(spare, path) then error("failed", 0) end
end

return M

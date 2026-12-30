-- Keeps playtime history in "Documents\Steam Playtime History", in one folder per Steam account:
--   history 2026.jsonl    one line per stretch of play, only ever added to
--   recorder state.json   Steam's last known totals and the games being played
--   playing now.json      rewritten every minute while a game runs, so a crash loses little
-- The menu decides what to record; this file only reads and writes safely.
local fs = require("fs")
local recycle = require("recycle")
local safe_json = require("safe_json")
local utils = require("utils")

local M = {}
local STATE, PLAYING, SPARE = "recorder state.json", "playing now.json", ".new"
local MAX_LINES, MAX_LINE = 5000, 4000

local function trim(path)
    return (path:gsub("/", "\\"):gsub("\\+$", ""))
end

local function root()
    local documents = trim(assert(utils.getenv("USERPROFILE"), "no user profile")) .. "\\Documents"
    local cloud = trim(utils.getenv("OneDrive") or "")
    -- OneDrive can take over the Documents folder.
    if not fs.is_directory(documents) and cloud ~= "" and fs.is_directory(cloud .. "\\Documents") then
        documents = cloud .. "\\Documents"
    end
    return documents .. "\\Steam Playtime History"
end
M.root = root

local function folder_for(account)
    if type(account) ~= "string" or not account:match("^%d+$") or #account > 20 then error("invalid account", 0) end
    return root() .. "\\Account " .. account
end

-- Creating a folder also reports false when it already exists, so check for the folder itself.
local function make_folder(path)
    local _, problem = fs.create_directories(path)
    if not fs.is_directory(path) then error("cannot create folder: " .. tostring(problem), 0) end
end

-- Nil if there is no such file. Raises "unreadable" if it is there but cannot be read, so it is never mistaken for empty.
local function read(path)
    if not fs.exists(path) then return nil end
    local text = utils.read_file(path)
    if type(text) ~= "string" then error("unreadable", 0) end
    return text
end

-- Replaces bytes that are not valid UTF-8, which a damaged file can contain and Steam cannot receive.
local function clean(text)
    if not text:find("[%z\128-\255]") then return text end
    local out, i = {}, 1
    while i <= #text do
        local plain = text:match("^[\1-\127]+", i)
        local sequence = plain
            or text:match("^[\194-\223][\128-\191]", i)
            or text:match("^\224[\160-\191][\128-\191]", i)
            or text:match("^[\225-\236\238\239][\128-\191][\128-\191]", i)
            or text:match("^\237[\128-\159][\128-\191]", i)
            or text:match("^\240[\144-\191][\128-\191][\128-\191]", i)
            or text:match("^[\241-\243][\128-\191][\128-\191][\128-\191]", i)
            or text:match("^\244[\128-\143][\128-\191][\128-\191]", i)
        out[#out + 1] = sequence or "?"
        i = i + #(sequence or "?")
    end
    return table.concat(out)
end

-- Writes a checked spare copy, then swaps it in, so an interrupted save leaves the old file whole.
local function replace(path, text)
    local spare = path .. SPARE
    if not utils.write_file(spare, text) or utils.read_file(spare) ~= text then error("failed", 0) end
    if not fs.rename(spare, path) then error("failed", 0) end
end

local function history_files(folder)
    local names = {}
    for _, entry in ipairs(fs.is_directory(folder) and fs.list(folder) or {}) do
        if not entry.is_directory and entry.name:match("^history %d%d%d%d%.jsonl$") then names[#names + 1] = entry.name end
    end
    table.sort(names)
    return names
end

-- The newest usable copy of a small file: text, or nil and "none" or "damaged".
local function read_small(path)
    local found = false
    for _, candidate in ipairs({ path, path .. SPARE }) do
        local text = read(candidate)
        if text then
            found = true
            if safe_json.decode(text) then return clean(text), "ok" end
        end
    end
    return nil, found and "damaged" or "none"
end

function M.load(account)
    local folder, parts = folder_for(account), {}
    for _, name in ipairs(history_files(folder)) do
        parts[#parts + 1] = clean(read(folder .. "\\" .. name) or "")
    end
    local state, state_code = read_small(folder .. "\\" .. STATE)
    local playing = read_small(folder .. "\\" .. PLAYING)
    return { code = "ok", folder = root(), history = table.concat(parts, "\n"), state = state, state_code = state_code, playing = playing }
end

function M.append(account, year, text)
    if type(year) ~= "number" or year ~= math.floor(year) or year < 1970 or year > 9999 or type(text) ~= "string" then error("invalid", 0) end
    local count = 0
    for line in text:gmatch("[^\n]+") do
        count = count + 1
        if #line > MAX_LINE or not safe_json.decode(line) then error("invalid", 0) end
    end
    if count == 0 or count > MAX_LINES then error("invalid", 0) end
    local folder = folder_for(account)
    make_folder(folder)
    local path = ("%s\\history %04d.jsonl"):format(folder, year)
    local before = read(path) or ""
    -- A line cut short by a crash must not swallow the next one.
    if before ~= "" and before:sub(-1) ~= "\n" then text = "\n" .. text end
    if text:sub(-1) ~= "\n" then text = text .. "\n" end
    if not utils.append_file(path, text) or utils.read_file(path) ~= before .. text then error("failed", 0) end
    return "ok"
end

local function save(account, name, text)
    if type(text) ~= "string" or not safe_json.decode(text) then error("invalid", 0) end
    local folder = folder_for(account)
    make_folder(folder)
    local path = folder .. "\\" .. name
    local old = read(path)
    if old and not safe_json.decode(old) then fs.rename(path, (path:gsub("%.json$", " (damaged).json"))) end
    replace(path, text)
    return "ok"
end

function M.save_state(account, text) return save(account, STATE, text) end
function M.save_playing(account, text) return save(account, PLAYING, text) end

-- Writes a new spreadsheet file and returns its name. Earlier exports are never replaced.
function M.export(text)
    if type(text) ~= "string" or text == "" then error("invalid", 0) end
    make_folder(root())
    local base = "Playtime export " .. os.date("%Y-%m-%d")
    for number = 1, 200 do
        local name = base .. (number > 1 and (" (%d)"):format(number) or "") .. ".csv"
        local path = root() .. "\\" .. name
        if not fs.exists(path) then
            if not utils.write_file(path, text) or utils.read_file(path) ~= text then error("failed", 0) end
            return name
        end
    end
    error("failed", 0)
end

-- Moves this account's recorded history to the Recycle Bin. Exported CSV files stay.
function M.delete(account)
    local folder = folder_for(account)
    local names = history_files(folder)
    for _, name in ipairs({ STATE, PLAYING }) do
        names[#names + 1] = name
        names[#names + 1] = name .. SPARE
        names[#names + 1] = (name:gsub("%.json$", " (damaged).json"))
    end
    local paths, bytes = {}, 0
    for _, name in ipairs(names) do
        local path = folder .. "\\" .. name
        if fs.exists(path) then
            paths[#paths + 1] = path
            bytes = bytes + (fs.file_size(path) or 0)
        end
    end
    if #paths == 0 then return "ok" end
    return recycle.move(paths, bytes)
end

return M

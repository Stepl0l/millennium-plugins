-- Keeps named launch options for each game in one file beside the save backups.
local fs = require("fs")
local json = require("json")
local safe_json = require("safe_json")
local utils = require("utils")
local backup = require("backup")

local M = {}
local MAX_PROFILES, MAX_NAME, MAX_OPTIONS = 30, 60, 4000

local function file()
    return backup.root() .. "\\launch profiles.json"
end

-- Raises "unreadable" rather than treating a damaged file as empty, so it is never overwritten.
local function read_all()
    if not fs.exists(file()) then return {} end
    local data = safe_json.decode(utils.read_file(file()))
    if not data then error("unreadable", 0) end
    return data
end

function M.get(appid)
    local list = read_all()[tostring(appid)]
    return type(list) == "table" and list or {}
end

function M.set(appid, text)
    local list = safe_json.decode(text)
    if not list or #list > MAX_PROFILES then error("invalid", 0) end
    local clean, names = {}, {}
    for i, item in ipairs(list) do
        local name, options = item.name, item.options
        if type(name) ~= "string" or type(options) ~= "string" then error("invalid", 0) end
        name = name:match("^%s*(.-)%s*$")
        if name == "" or #name > MAX_NAME * 4 or #options > MAX_OPTIONS or (name .. options):find("%c") or names[name:lower()] then
            error("invalid", 0)
        end
        names[name:lower()] = true
        clean[i] = { name = name, options = options }
    end
    local all = read_all()
    all[tostring(appid)] = #clean > 0 and clean or nil
    local encoded = json.encode(all)
    backup.make_folder(backup.root())
    -- Write a spare copy first, so an interrupted save cannot lose every profile.
    local spare = file() .. ".new"
    if not utils.write_file(spare, encoded) or utils.read_file(spare) ~= encoded then error("failed", 0) end
    if not utils.write_file(file(), encoded) then error("failed", 0) end
    fs.remove(spare)
    return "ok"
end

return M

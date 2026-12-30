-- Keeps this plugin's settings in one small file in the user's own AppData folder.
local fs = require("fs")
local json = require("json")
local safe_json = require("safe_json")
local utils = require("utils")

local M = {}
local cache

local function folder()
    local base = utils.getenv("LOCALAPPDATA")
    if not base or base == "" then error("no-folder", 0) end
    return base .. "\\Moonlight Launcher for Steam"
end

local function file() return folder() .. "\\settings.json" end

function M.get()
    if cache then return cache end
    local data = {}
    if fs.exists(file()) then
        data = safe_json.decode(utils.read_file(file()))
        if not data then
            -- Keep the damaged file rather than writing over it.
            fs.rename(file(), folder() .. "\\settings (damaged).json")
            data = {}
        end
    end
    if type(data.matches) ~= "table" then data.matches = {} end
    if type(data.apps) ~= "table" then data.apps = {} end
    cache = data
    return cache
end

function M.save()
    local data = M.get()
    local out = {}
    for key, value in pairs(data) do
        -- Empty lists are left out: Lua cannot tell an empty list from an empty object.
        if type(value) ~= "table" or next(value) ~= nil then out[key] = value end
    end
    -- An entirely empty table would be written as a list.
    out.version = 1
    fs.create_directories(folder())
    local spare = file() .. ".new"
    local encoded = json.encode(out)
    if not utils.write_file(spare, encoded) or utils.read_file(spare) ~= encoded then error("not-saved", 0) end
    if not fs.rename(spare, file()) then error("not-saved", 0) end
end

return M

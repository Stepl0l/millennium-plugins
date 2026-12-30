-- Finds installed games by reading Steam's own library files. Read-only.
local fs = require("fs")
local millennium = require("millennium")
local utils = require("utils")

local M = {}

local function unescape(value)
    return (value:gsub("\\\\", "\\"))
end

function M.libraries()
    local found, seen = {}, {}
    local function add(path)
        -- Millennium reports Steam's own folder with forward slashes, which Explorer does not open.
        path = path:gsub("/", "\\"):gsub("\\+$", "")
        local key = path:lower()
        if not seen[key] then
            seen[key] = true
            found[#found + 1] = path
        end
    end
    add(millennium.steam_path())
    local text = utils.read_file(fs.join(found[1], "steamapps", "libraryfolders.vdf"))
    if text then
        for path in text:gmatch('"path"%s+"([^"]*)"') do
            add(unescape(path))
        end
    end
    return found
end

-- Returns the install folder and the game's name, or nil when it is not installed.
function M.install_dir(appid)
    for _, library in ipairs(M.libraries()) do
        local apps = fs.join(library, "steamapps")
        local manifest = fs.join(apps, string.format("appmanifest_%d.acf", appid))
        local text = fs.exists(manifest) and utils.read_file(manifest)
        local dir = text and text:match('"installdir"%s+"([^"]*)"')
        if dir and dir ~= "" and not dir:find("[/\\:]") and dir ~= ".." and dir ~= "." then
            local path = fs.join(apps, "common", dir)
            if fs.is_directory(path) then
                return path, text:match('"name"%s+"([^"]*)"')
            end
        end
    end
    return nil
end

-- Every installed game's id and name, leaving out Steam's shared components.
function M.installed()
    local names = {}
    for _, library in ipairs(M.libraries()) do
        local apps = fs.join(library, "steamapps")
        for _, entry in ipairs(fs.is_directory(apps) and fs.list(apps) or {}) do
            local id = tonumber(entry.name:match("^appmanifest_(%d+)%.acf$") or "")
            if id and id ~= 228980 then
                names[id] = (utils.read_file(fs.join(apps, entry.name)) or ""):match('"name"%s+"([^"]*)"') or ""
            end
        end
    end
    return names
end

return M

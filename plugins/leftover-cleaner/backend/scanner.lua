-- Finds files in Steam libraries that belong to no installed game. Read-only.
-- When something cannot be checked properly it is reported and left out, never guessed.
local fs = require("fs")
local millennium = require("millennium")
local utils = require("utils")

local M = {}

-- Steam's own shared content: it has no ordinary "installed game" entry.
local KEEP_IDS = { [228980] = true, [241100] = true }
local KEEP_FOLDERS = { ["steamworks shared"] = true, ["steam controller configs"] = true }

local function trim(path)
    return (path:gsub("/", "\\"):gsub("\\+$", ""))
end

local function libraries(problems)
    local root = trim(millennium.steam_path())
    local found, seen = { root }, { [root:lower()] = true }
    local text = utils.read_file(fs.join(root, "steamapps", "libraryfolders.vdf"))
    if not text then
        problems[#problems + 1] = "Steam's list of library folders could not be read"
        return found
    end
    for path in text:gmatch('"path"%s+"([^"]*)"') do
        path = trim((path:gsub("\\\\", "\\")))
        if not seen[path:lower()] then
            seen[path:lower()] = true
            found[#found + 1] = path
        end
    end
    return found
end

-- Reads one library's manifests. Returns its installed folder names, or nil if any is unreadable.
local function read_manifests(apps, installed)
    local entries = fs.list(apps)
    if not entries then return nil end
    local folders, complete = {}, true
    for _, entry in ipairs(entries) do
        local id = entry.name:match("^appmanifest_(%d+)%.acf$")
        if id then
            local text = utils.read_file(fs.join(apps, entry.name))
            local flags = tonumber(text and text:match('"StateFlags"%s+"(%d+)"') or 0)
            local known = installed[tonumber(id)]
            installed[tonumber(id)] = {
                name = text and text:match('"name"%s+"([^"]*)"') or known and known.name,
                flags = math.max(flags, known and known.flags or 0),
            }
            local dir = text and text:match('"installdir"%s+"([^"]*)"')
            if dir and dir ~= "" then folders[dir:lower()] = true else complete = false end
        end
    end
    return complete and folders or nil
end

-- True for symbolic links and junctions, whose contents live somewhere else.
local function is_link(parent, name, path)
    if fs.is_symlink(path) then return true end
    local real_parent, real = fs.canonical(parent), fs.canonical(path)
    if not real_parent or not real then return true end
    return trim(real):lower() ~= (trim(real_parent) .. "\\" .. name):lower()
end
M.is_link = is_link

-- The Steam libraries that could be fully read, and what Steam says is installed in any library.
function M.read_libraries(problems)
    local readable, installed = {}, {}
    for _, library in ipairs(libraries(problems)) do
        local apps = fs.join(library, "steamapps")
        local folders = fs.is_directory(apps) and read_manifests(apps, installed)
        if folders then
            readable[#readable + 1] = { path = library, apps = apps, folders = folders }
        else
            problems[#problems + 1] = library .. " could not be fully read, so it was skipped"
        end
    end
    return readable, installed
end

function M.find()
    local items, problems = {}, {}
    local by_key = {}

    local function add(kind, library, parent, entry, appid)
        local key = appid and (kind .. appid .. library:lower())
        local item = key and by_key[key]
        if not item then
            item = { id = #items + 1, kind = kind, appid = appid, name = entry.name, library = library, paths = {} }
            items[#items + 1] = item
            if key then by_key[key] = item end
        end
        local path = fs.join(parent, entry.name)
        item.paths[#item.paths + 1] = path
        item.folder = item.folder or (entry.is_directory and path or parent)
        if entry.is_directory and is_link(parent, entry.name, path) then item.linked = true end
        item.modified = math.max(item.modified or 0, fs.last_write_time(path) or 0)
    end

    local readable, installed = M.read_libraries(problems)
    for _, library in ipairs(readable) do
        local common = fs.join(library.apps, "common")
        for _, entry in ipairs(fs.is_directory(common) and fs.list(common) or {}) do
            local name = entry.name:lower()
            if entry.is_directory and not library.folders[name] and not KEEP_FOLDERS[name] then
                add("game", library.path, common, entry)
            end
        end
        -- A game in an unreadable library could own these, so only judge them with a full picture.
        if #problems == 0 then
            local function by_id(kind, folder, pattern)
                for _, entry in ipairs(fs.is_directory(folder) and fs.list(folder) or {}) do
                    local id = tonumber(entry.name:match(pattern) or "")
                    if id and id > 0 and not installed[id] and not KEEP_IDS[id] then
                        add(kind, library.path, folder, entry, id)
                    end
                end
            end
            by_id("shader", fs.join(library.apps, "shadercache"), "^(%d+)$")
            by_id("workshop", fs.join(library.apps, "workshop", "content"), "^(%d+)$")
            by_id("download", fs.join(library.apps, "workshop", "downloads"), "^(%d+)$")
            by_id("download", fs.join(library.apps, "downloading"), "^(%d+)$")
            by_id("download", fs.join(library.apps, "downloading"), "^state_(%d+)_")
            by_id("download", fs.join(library.apps, "temp"), "^(%d+)$")
        end
    end
    return items, problems
end

-- Starts measuring an item. Call step() until it returns true. Give job.list to collect every file too.
function M.measure(item)
    return { pending = { unpack(item.paths) }, bytes = 0, files = 0, skipped = 0 }
end

function M.step(job, budget_ms)
    local stop = utils.time_ms() + budget_ms
    while #job.pending > 0 do
        local path = table.remove(job.pending)
        if fs.is_directory(path) then
            local entries = fs.list(path)
            if not entries then job.skipped = job.skipped + 1 end
            for _, entry in ipairs(entries or {}) do
                local child = fs.join(path, entry.name)
                if entry.is_directory then
                    if is_link(path, entry.name, child) then
                        job.skipped = job.skipped + 1
                    else
                        job.pending[#job.pending + 1] = child
                    end
                elseif not entry.is_symlink then
                    job.files = job.files + 1
                    job.bytes = job.bytes + (entry.size or 0)
                    if job.list then job.list[#job.list + 1] = { folder = path, name = entry.name, path = child, bytes = entry.size or 0 } end
                end
            end
        else
            job.files = job.files + 1
            job.bytes = job.bytes + (fs.file_size(path) or 0)
        end
        if utils.time_ms() >= stop then break end
    end
    return #job.pending == 0
end

return M

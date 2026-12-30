-- Finds and clears shader caches: Steam's own for installed games, and the graphics driver's.
-- Steam's caches for games that are gone are leftovers, and scanner.lua lists those.
local fs = require("fs")
local recycle = require("recycle")
local scanner = require("scanner")
local utils = require("utils")

local M = {}

-- Inside %LOCALAPPDATA%. "whole" folders hold files that only make sense together.
local DRIVER_CACHES = {
    { name = "NVIDIA DirectX cache", folders = { "NVIDIA", "DXCache" } },
    { name = "NVIDIA OpenGL cache", folders = { "NVIDIA", "GLCache" } },
    { name = "AMD DirectX cache", folders = { "AMD", "DxCache" } },
    { name = "AMD DirectX 12 cache", folders = { "AMD", "DxcCache" } },
    { name = "Windows DirectX cache", folders = { "D3DSCache" }, whole = true },
}
-- How many files to hand to the Recycle Bin at once.
local BATCH = 40

-- Follows folder names down from a base folder. Returns the path, and true if any step is a link. Nil if missing.
local function walk(base, folders)
    local path, linked = base, false
    for _, name in ipairs(folders) do
        local child = fs.join(path, name)
        if not fs.is_directory(child) then return nil end
        linked = linked or scanner.is_link(path, name, child)
        path = child
    end
    return path, linked
end

function M.find()
    local items, problems = {}, {}
    local function add(item, linked)
        item.id = #items + 1
        if linked then item.linked = true end
        items[item.id] = item
    end

    local readable, installed = scanner.read_libraries(problems)
    for _, library in ipairs(readable) do
        local cache, cache_linked = walk(library.path, { "steamapps", "shadercache" })
        local entries = cache and fs.list(cache)
        if cache and not entries then problems[#problems + 1] = cache .. " could not be read, so it was skipped" end
        -- Steam gives its own folder in lower case, so ask Windows how it is really written.
        local shown = fs.canonical(library.path) or library.path
        for _, entry in ipairs(entries or {}) do
            local id = tonumber(entry.name:match("^[1-9]%d*$") or "")
            if id and installed[id] and entry.is_directory then
                local folder = fs.join(cache, entry.name)
                add({ kind = "game", appid = id, name = installed[id].name or ("App " .. entry.name), library = shown, folder = folder },
                    cache_linked or scanner.is_link(cache, entry.name, folder))
            end
        end
    end

    local base = (utils.getenv("LOCALAPPDATA") or ""):gsub("/", "\\"):gsub("\\+$", "")
    if base:match("^%a:\\[^\\]") then
        for _, cache in ipairs(DRIVER_CACHES) do
            local folder, linked = walk(base, cache.folders)
            if folder then add({ kind = "driver", name = cache.name, folder = folder, whole = cache.whole }, linked) end
        end
    end
    return items, problems, installed
end

-- Why Steam's records say this must wait, or nil if it is fine to go ahead.
local function blocked(item, installed, win)
    local running = win.steam_number("", "RunningAppID")
    if not running then return "steam-unknown" end
    local function state(id)
        local flags, key = installed[id].flags, "\\Apps\\" .. string.format("%d", id)
        local APP_RUNNING, UPDATING = 64, 256
        if running == id or math.floor(flags / APP_RUNNING) % 2 == 1 or (win.steam_number(key, "Running") or 0) ~= 0 then return "game-running" end
        -- Every flag from here up is a stage of updating, moving or checking a game.
        if flags >= UPDATING or (win.steam_number(key, "Updating") or 0) ~= 0 then return "game-updating" end
    end
    if item.kind == "game" then return state(item.appid) end
    -- All games share the driver's caches.
    if running ~= 0 then return "any-running" end
    for id in pairs(installed) do
        if state(id) == "game-running" then return "any-running" end
    end
end

local function measure(folder)
    local job = scanner.measure({ paths = { folder } })
    job.list = {}
    while not scanner.step(job, 1000) do end
    return job
end

local function clear_game(item, win)
    local job = measure(item.folder)
    if job.skipped > 0 then return { code = "links" } end
    if job.files == 0 then return { code = "empty" } end
    for _, file in ipairs(job.list) do
        if not win.is_free(file.path) then return { code = "busy" } end
    end
    return { code = recycle.move({ item.folder }, job.bytes, win), files = job.files, bytes = job.bytes }
end

-- Moves the files nothing is using and leaves the folders. Files that belong together go or stay together.
local function clear_driver(item, win)
    local job = measure(item.folder)
    if job.files == 0 then return { code = "empty" } end
    local groups, by_key = {}, {}
    for _, file in ipairs(job.list) do
        local key = file.folder .. "\\" .. (item.whole and "" or file.name:gsub("%.[^.]*$", ""))
        if not by_key[key] then
            by_key[key] = {}
            groups[#groups + 1] = by_key[key]
        end
        table.insert(by_key[key], file)
    end

    local result = { code = "ok", files = 0, bytes = 0, busy_files = 0, busy_bytes = 0 }
    local function count(files, kind)
        for _, file in ipairs(files) do
            result[kind .. "files"] = result[kind .. "files"] + 1
            result[kind .. "bytes"] = result[kind .. "bytes"] + file.bytes
        end
    end

    -- Check there is room for everything before moving anything.
    local problem = recycle.check(item.folder, job.bytes, win)
    if problem then return { code = problem } end

    local batch = {}
    local function move_batch()
        if #batch == 0 then return true end
        local paths, bytes = {}, 0
        for i, file in ipairs(batch) do
            paths[i], bytes = file.path, bytes + file.bytes
        end
        local code = recycle.move(paths, bytes, win)
        local gone, left = {}, {}
        for _, file in ipairs(batch) do
            table.insert(recycle.exists(file.path) and left or gone, file)
        end
        batch = {}
        count(left, "busy_")
        count(gone, "")
        if code == "ok" then return true end
        -- A file was taken or removed by another program just now. Stop, and say exactly what happened.
        result.code = #gone > 0 and "not-confirmed" or result.files > 0 and "stopped" or code
        return false
    end

    for _, group in ipairs(groups) do
        local free = true
        for _, file in ipairs(group) do
            free = free and win.is_free(file.path)
        end
        if free then
            for _, file in ipairs(group) do batch[#batch + 1] = file end
        else
            count(group, "busy_")
        end
        if #batch >= BATCH and not move_batch() then return result end
    end
    if move_batch() and result.files == 0 then result.code = "busy" end
    return result
end

-- Clears an item from an earlier find(). Only acts on a folder that a fresh find() lists again.
function M.clear(item, win)
    win = win or recycle.windows()
    if not win then return { code = "unsupported" } end
    local items, _, installed = M.find()
    for _, current in ipairs(items) do
        if current.kind == item.kind and current.appid == item.appid and current.folder == item.folder then
            if current.linked then return { code = "links" } end
            local reason = blocked(current, installed, win)
            if reason then return { code = reason } end
            return (current.kind == "game" and clear_game or clear_driver)(current, win)
        end
    end
    return { code = "changed" }
end

return M

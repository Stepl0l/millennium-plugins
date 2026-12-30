-- Copies a game's saves and settings to "Documents\Game Toolkit Backups" and puts them back.
-- A copy only counts once it has been checked, and a restore always keeps the current saves first.
local fs = require("fs")
local json = require("json")
local safe_json = require("safe_json")
local utils = require("utils")

local M = {}

local KEEP_AUTOMATIC = 10
local MAX_FILES, MAX_BYTES = 20000, 1024 ^ 3
local MAX_CONFIG_BYTES = 50 * 1024 ^ 2
local SPARE_BYTES = 200 * 1024 ^ 2
local REASONS = {
    before = "before playing",
    after = "after playing",
    manual = "manual",
    restore = "before restore",
}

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
    return documents .. "\\Game Toolkit Backups"
end
M.root = root

-- Creating a folder also reports false when it already exists, so check for the folder itself.
function M.make_folder(path)
    local _, problem = fs.create_directories(path)
    if not fs.is_directory(path) then error("cannot create folder: " .. tostring(problem), 0) end
end

-- True if `path` is `parent` or somewhere inside it.
local function within(path, parent)
    return (path:lower() .. "\\"):sub(1, #parent + 1) == parent:lower() .. "\\"
end

-- Refuses folders that hold far more than one game's saves, such as all of Documents.
local function is_sensible(path, ctx)
    if not path:match("^%a:\\[^\\]") or path:find("[%c<>|\"*?]") or path:find(":", 3, true) or path:find("\\%.%.?\\") or path:find("\\%.%.?$") then
        return false
    end
    if within(path, root()) or within(root(), path) then return false end
    local shared = { ctx.steam }
    if ctx.install then shared[#shared + 1] = ctx.install end
    for _, name in ipairs({ "USERPROFILE", "APPDATA", "LOCALAPPDATA", "PROGRAMDATA", "PUBLIC", "SystemRoot", "ProgramFiles" }) do
        shared[#shared + 1] = utils.getenv(name)
    end
    for _, base in ipairs({ utils.getenv("USERPROFILE") or "", utils.getenv("OneDrive") or "" }) do
        if base ~= "" then
            for _, sub in ipairs({ "Documents", "Documents\\My Games", "Saved Games", "Desktop", "Downloads", "AppData\\LocalLow" }) do
                shared[#shared + 1] = trim(base) .. "\\" .. sub
            end
        end
    end
    for _, folder in pairs(shared) do
        if within(trim(folder), path) then return false end
    end
    return true
end

-- Drops unsuitable folders and ones already covered by another. Second result: were any refused?
function M.usable(folders, ctx)
    local kept, refused = {}, false
    local candidates = {}
    for _, folder in ipairs(folders) do
        folder = trim(folder)
        if folder:lower():match("\\userdata\\%d+\\%d+$") then
            -- Steam keeps its own cloud records beside these folders; they must not be rolled back.
            for _, entry in ipairs(fs.is_directory(folder) and fs.list(folder) or {}) do
                if entry.is_directory then candidates[#candidates + 1] = folder .. "\\" .. entry.name end
            end
        else
            candidates[#candidates + 1] = folder
        end
    end
    for _, folder in ipairs(candidates) do
        if not is_sensible(folder, ctx) then
            refused = true
        elseif fs.is_directory(folder) then
            kept[#kept + 1] = folder
        end
    end
    table.sort(kept, function(a, b) return #a < #b end)
    local out = {}
    for _, folder in ipairs(kept) do
        local covered = false
        for _, other in ipairs(out) do covered = covered or within(folder, other) end
        if not covered then out[#out + 1] = folder end
    end
    return out, refused
end

local function is_link(parent, name, path)
    if fs.is_symlink(path) then return true end
    local real_parent, real = fs.canonical(parent), fs.canonical(path)
    return not real_parent or not real or trim(real):lower() ~= (trim(real_parent) .. "\\" .. name):lower()
end

-- Lists every file in a folder. Raises a short code if it cannot be listed completely.
local function survey(folder)
    local files, bytes, pending = {}, 0, { "" }
    while #pending > 0 do
        local relative = table.remove(pending)
        local dir = folder .. relative
        local entries = fs.list(dir)
        if not entries then error("unreadable", 0) end
        for _, entry in ipairs(entries) do
            local child = relative .. "\\" .. entry.name
            if is_link(dir, entry.name, folder .. child) then error("linked", 0) end
            if entry.is_directory then
                pending[#pending + 1] = child
            else
                local size = entry.size or fs.file_size(folder .. child)
                if not size then error("unreadable", 0) end
                files[#files + 1] = { path = child, size = size, time = fs.last_write_time(folder .. child) or 0 }
                bytes = bytes + size
                if #files > MAX_FILES or bytes > MAX_BYTES then error("too-big", 0) end
            end
        end
    end
    table.sort(files, function(a, b) return a.path < b.path end)
    return { path = folder, files = files, bytes = bytes }
end

local function survey_all(folders)
    local all, files, bytes, names, times = {}, 0, 0, {}, {}
    for i, folder in ipairs(folders) do
        all[i] = survey(folder)
        files, bytes = files + #all[i].files, bytes + all[i].bytes
        names[#names + 1] = folder:lower()
        for _, file in ipairs(all[i].files) do
            names[#names + 1] = file.path .. "|" .. file.size
            times[#times + 1] = string.format("%d", file.time)
        end
    end
    return { folders = all, files = files, bytes = bytes, times = table.concat(times, "\n"),
        signature = string.format("%.17g", utils.hash(table.concat(names, "\n"))) }
end

-- Same files, sizes and times. Millennium's file times can differ by a second between two readings
-- of an untouched file, so a second either way counts as the same.
local function same(a, b)
    if a.signature ~= b.signature then return false end
    local next_time = b.times:gmatch("%-?%d+")
    for time in a.times:gmatch("%-?%d+") do
        local other = next_time()
        if not other or math.abs(tonumber(time) - tonumber(other)) > 1 then return false end
    end
    return next_time() == nil
end

-- Adds settings folders to the save folders. Second result: folders that must be restored by hand,
-- because they sit inside the game itself, among files that game updates replace.
function M.add_configs(saves, configs, ctx)
    local folders, by_hand = {}, {}
    for i, folder in ipairs(saves) do folders[i] = folder end
    for _, folder in ipairs((M.usable(configs, ctx))) do
        local overlaps = false
        for _, save in ipairs(saves) do overlaps = overlaps or within(folder, save) or within(save, folder) end
        local ok, contents = pcall(survey, folder)
        -- Settings are a bonus: leave out any that would get in the way of the saves.
        if not overlaps and ok and #contents.files > 0 and contents.bytes <= MAX_CONFIG_BYTES then
            folders[#folders + 1] = folder
            if ctx.install and within(folder, trim(ctx.install)) then by_hand[folder] = true end
        end
    end
    return folders, by_hand
end

-- Copies a surveyed folder and checks that every file arrived at its full size.
local function copy_folder(survey_result, from, to)
    M.make_folder(to)
    for _, file in ipairs(survey_result.files) do
        local target = to .. file.path
        fs.create_directories((target:gsub("\\[^\\]+$", "")))
        local copied, problem = fs.copy(from .. file.path, target)
        if not copied then error("copy: " .. tostring(problem), 0) end
        if fs.file_size(target) ~= file.size then error("changing", 0) end
    end
end

local function game_folder(appid, name)
    local suffix = string.format(" (%d)", appid)
    for _, entry in ipairs(fs.is_directory(root()) and fs.list(root()) or {}) do
        if entry.is_directory and entry.name:sub(-#suffix) == suffix then return root() .. "\\" .. entry.name end
    end
    local clean = (name or ""):gsub("®", ""):gsub("™", ""):gsub("©", ""):gsub('[<>:"/\\|%?%*%c]', "")
    if #clean > 80 then clean = clean:gsub("[\128-\255]", ""):sub(1, 80) end
    clean = clean:gsub("^%s+", ""):gsub("[%s%.]+$", "")
    return root() .. "\\" .. (clean ~= "" and clean or "Game") .. suffix
end

-- Finished backups, newest first.
function M.list(appid, name)
    local dir, out = game_folder(appid, name), {}
    for _, entry in ipairs(fs.is_directory(dir) and fs.list(dir) or {}) do
        if entry.is_directory and entry.name:match("^%d%d%d%d%-%d%d%-%d%d %d%d%-%d%d%-%d%d ") and not entry.name:match("%.partial$") then
            local info = safe_json.decode(utils.read_file(dir .. "\\" .. entry.name .. "\\backup.json"))
            if info and info.appid == appid and type(info.folders) == "table" then
                info.id, info.location = entry.name, dir .. "\\" .. entry.name
                out[#out + 1] = info
            end
        end
    end
    table.sort(out, function(a, b) return a.id > b.id end)
    return out, dir
end

local function prune(appid, name)
    local kept = 0
    for _, backup in ipairs((M.list(appid, name))) do
        if backup.reason == "before" or backup.reason == "after" then
            kept = kept + 1
            if kept > KEEP_AUTOMATIC then fs.remove_all(backup.location) end
        end
    end
end

-- Returns "ok", "unchanged" (an identical backup exists) or "empty". Raises a short code on failure.
function M.save(appid, name, folders, reason, by_hand)
    assert(REASONS[reason], "failed")
    local current = survey_all(folders)
    if current.files == 0 then return "empty" end
    local backups, dir = M.list(appid, name)
    for _, backup in ipairs(backups) do
        if backup.signature == current.signature then
            local times = utils.read_file(backup.location .. "\\times.txt")
            if times and same({ signature = backup.signature, times = times }, current) then return "unchanged" end
        end
    end

    M.make_folder(dir)
    local space = fs.space_info(dir)
    if not space or space.available < current.bytes + SPARE_BYTES then error("no-space", 0) end

    local final = dir .. "\\" .. os.date("%Y-%m-%d %H-%M-%S") .. " " .. REASONS[reason]
    local partial = final .. ".partial"
    if fs.exists(final) or fs.exists(partial) then error("busy", 0) end
    local ok, problem = pcall(function()
        local info = { appid = appid, name = name, reason = reason, created = math.floor(utils.time()),
            signature = current.signature, files = current.files, bytes = current.bytes, folders = {} }
        for i, folder in ipairs(current.folders) do
            info.folders[i] = { path = folder.path, dir = tostring(i), files = #folder.files,
                by_hand = by_hand and by_hand[folder.path] or nil }
            copy_folder(folder, folder.path, partial .. "\\" .. i)
        end
        -- If the game wrote to its saves during the copy, the copy may be a mix of old and new.
        if not same(survey_all(folders), current) then error("changing", 0) end
        if not utils.write_file(partial .. "\\times.txt", current.times) then error("cannot write times.txt", 0) end
        if not utils.write_file(partial .. "\\backup.json", json.encode(info)) then error("cannot write backup.json", 0) end
        local renamed, problem = fs.rename(partial, final)
        if not renamed then error("rename: " .. tostring(problem), 0) end
    end)
    if not ok then
        fs.remove_all(partial)
        error(problem, 0)
    end
    prune(appid, name)
    return "ok"
end

-- Puts a backup back. Raises a short code, with the current saves left as they were, on failure.
function M.restore(appid, name, id, ctx)
    local chosen
    for _, backup in ipairs((M.list(appid, name))) do
        if backup.id == id then chosen = backup end
    end
    if not chosen then error("missing", 0) end

    local jobs, existing = {}, {}
    local automatic = {}
    for _, folder in ipairs(chosen.folders) do
        if not folder.by_hand then automatic[#automatic + 1] = folder end
    end
    if #automatic == 0 then error("by-hand", 0) end
    for _, folder in ipairs(automatic) do
        local path = type(folder.path) == "string" and trim(folder.path) or ""
        if not is_sensible(path, ctx) or not tostring(folder.dir):match("^%d+$") then error("missing", 0) end
        local source = chosen.location .. "\\" .. folder.dir
        -- A backed-up folder can be empty, in which case nothing was copied for it.
        local copied = fs.is_directory(source) and survey(source) or { files = {}, bytes = 0 }
        if #copied.files ~= folder.files then error("damaged", 0) end
        if fs.exists(path .. ".toolkit-old") then error("unfinished", 0) end
        jobs[#jobs + 1] = { path = path, source = source, survey = copied }
        if fs.is_directory(path) then existing[#existing + 1] = path end
    end

    if #existing > 0 then M.save(appid, name, existing, "restore") end
    local before = survey_all(existing)

    -- Prepare everything beside the real folders first, then swap by renaming.
    local swapped = {}
    local ok, problem = pcall(function()
        for _, job in ipairs(jobs) do
            fs.remove_all(job.path .. ".toolkit-new")
            copy_folder(job.survey, job.source, job.path .. ".toolkit-new")
        end
        if not same(survey_all(existing), before) then error("changing", 0) end
        for _, job in ipairs(jobs) do
            local had = fs.is_directory(job.path)
            if had and not fs.rename(job.path, job.path .. ".toolkit-old") then error("in-use", 0) end
            if not fs.rename(job.path .. ".toolkit-new", job.path) then
                if had then fs.rename(job.path .. ".toolkit-old", job.path) end
                error("in-use", 0)
            end
            swapped[#swapped + 1] = { path = job.path, had = had }
        end
    end)
    if not ok then
        for i = #swapped, 1, -1 do
            local path = swapped[i].path
            if fs.rename(path, path .. ".toolkit-new") and swapped[i].had then fs.rename(path .. ".toolkit-old", path) end
        end
        for _, job in ipairs(jobs) do fs.remove_all(job.path .. ".toolkit-new") end
        error(problem, 0)
    end
    -- The replaced saves are in the "before restore" backup made above.
    for _, item in ipairs(swapped) do
        if item.had then fs.remove_all(item.path .. ".toolkit-old") end
    end
    return "ok"
end

local function chosen_file()
    return root() .. "\\chosen folders.json"
end

local function read_chosen()
    return safe_json.decode(utils.read_file(chosen_file())) or {}
end

-- Games that have a backup or a chosen folder, whether or not they are installed.
function M.known_games()
    local names = {}
    for id in pairs(read_chosen()) do
        if tonumber(id) then names[tonumber(id)] = "" end
    end
    for _, entry in ipairs(fs.is_directory(root()) and fs.list(root()) or {}) do
        local name, id = entry.name:match("^(.*) %((%d+)%)$")
        if id and entry.is_directory then names[tonumber(id)] = name end
    end
    return names
end

function M.chosen_folder(appid)
    local path = read_chosen()[tostring(appid)]
    return type(path) == "string" and path or nil
end

function M.choose_folder(appid, path, ctx)
    path = trim(path)
    if not fs.is_directory(path) then error("missing", 0) end
    if #M.usable({ path }, ctx) == 0 then error("too-broad", 0) end
    survey(path)
    local all = read_chosen()
    all[tostring(appid)] = path
    M.make_folder(root())
    if not utils.write_file(chosen_file(), json.encode(all)) then error("failed", 0) end
    return "ok"
end

return M

-- Finds Moonlight and runs its documented commands: list, stream and pair.
-- Command line: moonlight-qt, app/cli/commandlineparser.cpp.
local settings = require("settings")
local utils = require("utils")
local windows = require("windows")

local M = {}
local LIST_TIMEOUT = 50 -- Moonlight itself looks for the computer for 30 seconds.
local MAX_APPS, MAX_NAME = 2000, 400
local listing, streaming

-- Only a file called Moonlight.exe on a drive of this PC is ever accepted.
function M.usable_program(path)
    if type(path) ~= "string" or #path > 1000 then return nil end
    path = path:gsub("/", "\\")
    if not path:match("^%a:\\") or path:lower():match("([^\\]*)$") ~= "moonlight.exe" then return nil end
    if path:find('[%c<>|"?*]') or path:find(":", 3, true) or (path .. "\\"):find("\\%.+\\") then return nil end
    return windows.is_file(path) and path or nil
end

-- The chosen Moonlight.exe, else one in a usual place. Nil if there is none.
function M.program()
    local chosen = settings.get().program
    if chosen then return M.usable_program(chosen) end
    local FOLDER = "\\Moonlight Game Streaming\\Moonlight.exe"
    for _, place in ipairs({
        { "ProgramW6432", FOLDER }, { "ProgramFiles", FOLDER }, { "ProgramFiles(x86)", FOLDER },
        { "LOCALAPPDATA", "\\Programs" .. FOLDER },
        { "USERPROFILE", "\\scoop\\apps\\moonlight\\current\\Moonlight.exe" },
    }) do
        local base = utils.getenv(place[1])
        -- Millennium gives these in the PC's own code page.
        local path = base and base ~= "" and M.usable_program(windows.from_program_text(base) .. place[2])
        if path then return path end
    end
    return nil
end

local function valid_port(port)
    return port == "" or (port:match("^:%d%d?%d?%d?%d?$") ~= nil and tonumber(port:sub(2)) >= 1 and tonumber(port:sub(2)) <= 65535)
end

-- A computer name, an IPv4 or an IPv6 address, with an optional port. Returns it trimmed, or nil.
function M.valid_host(text)
    if type(text) ~= "string" then return nil end
    text = text:match("^%s*(.-)%s*$")
    if #text == 0 or #text > 260 then return nil end
    local inside, port = text:match("^%[([%x:%.]+)%](.*)$")
    if inside then return inside:find(":.*:") and valid_port(port) and text or nil end
    if text:find(":.*:") then return text:match("^[%x:%.]+$") end
    local name
    name, port = text:match("^([%w%._%-]+)(.*)$")
    if not name or not valid_port(port) then return nil end
    for part in (name .. "."):gmatch("(.-)%.") do
        if #part == 0 or #part > 63 or part:match("^%-") or part:match("%-$") then return nil end
    end
    if name:match("^[%d%.]+$") then
        local a, b, c, d = name:match("^(%d+)%.(%d+)%.(%d+)%.(%d+)$")
        if not a then return nil end
        for _, n in ipairs({ a, b, c, d }) do if #n > 3 or tonumber(n) > 255 then return nil end end
    end
    return text
end

local function whole(value, low, high)
    return type(value) == "number" and value == math.floor(value) and value >= low and value <= high
end

-- Resolution, frame rate and bitrate; anything left out is up to Moonlight.
function M.valid_quality(q)
    if q.resolution ~= nil then
        local w, h = tostring(q.resolution):match("^(%d%d%d%d?)x(%d%d%d%d?)$")
        if not w then return false end
    end
    return (q.fps == nil or whole(q.fps, 10, 480)) and (q.bitrate == nil or whole(q.bitrate, 500, 500000))
end

local function ready()
    local program, host = M.program(), M.valid_host(settings.get().host)
    if not program then error("no-moonlight", 0) end
    if not host then error("no-host", 0) end
    return program, host
end

function M.start_list()
    local program, host = ready()
    if listing then
        if listing.host == host and listing.program == program then return "ok" end
        listing.job:stop()
        listing.job:close()
        listing = nil
    end
    listing = { host = host, program = program, started = utils.time(), job = windows.start(program, { "list", host }, true) }
    return "ok"
end

local function read_names(text)
    local apps, seen = {}, {}
    for line in text:gmatch("[^\r\n]+") do
        local name = windows.from_program_text(line)
        if name:find("%S") and #name <= MAX_NAME and not seen[name] and #apps < MAX_APPS then
            seen[name] = true
            apps[#apps + 1] = name
        end
    end
    return apps
end

-- Sorts out why `list` failed, from app/cli/listapps.cpp.
local function reason(exit, errors)
    if errors:find("Failed to connect to", 1, true) then return "unreachable" end
    -- Moonlight may translate this message, but nothing else ends with -1.
    if errors:find("has not been paired", 1, true) or exit == 0xFFFFFFFF then return "not-paired" end
    if errors:find("Invalid action", 1, true) then return "old-moonlight" end
    return "list-failed"
end

-- "working", "ok" or why it failed, and Moonlight's own last words.
function M.poll_list()
    if not listing then return "idle" end
    local job, current = listing.job, listing
    local ok, problem = pcall(job.read, job)
    local exit = ok and job:exit_code()
    if ok and not exit then
        if utils.time() - listing.started < LIST_TIMEOUT then return "working" end
        problem = "unreachable"
    end
    if exit then ok, problem = pcall(job.read, job) end -- Anything written just before it closed.
    listing = nil
    job:stop()
    local text, errors = job:output()
    job:close()
    if not exit or not ok then return problem == "unreachable" and problem or "list-failed", tostring(problem) end
    if exit ~= 0 then
        local last = errors:match("([^\r\n]+)[\r\n]*$") or ""
        return reason(exit, errors), windows.from_program_text(last):gsub("%c", " "):sub(1, 300)
    end
    local data = settings.get()
    if data.host ~= current.host then return "idle" end
    data.apps, data.listed_at = read_names(text), math.floor(utils.time())
    settings.save()
    return "ok"
end

-- Moonlight writes "?" for letters this PC's code page lacks, so such an entry also stands for the real name.
local function stands_for(entry, name)
    if entry == name then return true end
    if not entry:find("?", 1, true) then return false end
    local pattern = entry:gsub("[%^%$%(%)%%%.%[%]%*%+%-]", "%%%0"):gsub("%?", "[%%z\1-\127\194-\244][\128-\191]*")
    return name:match("^" .. pattern .. "$") ~= nil
end

function M.listed(name)
    if type(name) ~= "string" or #name > MAX_NAME then return false end
    for _, entry in ipairs(settings.get().apps) do
        if stands_for(entry, name) then return true end
    end
    return false
end

function M.start_stream(name)
    local program, host = ready()
    if not M.listed(name) then return "not-listed" end
    if name:find('[%c"]') then return "bad-name" end
    if streaming then
        if not streaming:exit_code() then return "already-open" end
        streaming:close()
        streaming = nil
    end
    local data = settings.get()
    if not M.valid_quality(data) then error("bad settings", 0) end
    local arguments = { "stream" }
    local function add(option, value)
        if value == nil then return end
        arguments[#arguments + 1] = option
        arguments[#arguments + 1] = tostring(value)
    end
    add("--resolution", data.resolution)
    add("--fps", data.fps)
    add("--bitrate", data.bitrate)
    -- After "--" nothing is read as an option, even a game called "-hdr".
    for _, value in ipairs({ "--", host, name }) do arguments[#arguments + 1] = value end
    streaming = windows.start(program, arguments, false)
    return "ok"
end

function M.check_stream()
    if not streaming then return "closed" end
    local exit = streaming:exit_code()
    if not exit then return "open" end
    streaming:close()
    streaming = nil
    return exit == 0 and "closed" or "failed"
end

-- Opens Moonlight's own pairing window, which shows the PIN.
function M.pair()
    local program, host = ready()
    windows.start(program, { "pair", host }, false):close()
    return "ok"
end

-- Leaves a running stream alone.
function M.shut_down()
    if listing then
        listing.job:stop()
        listing.job:close()
        listing = nil
    end
    if streaming then
        streaming:close()
        streaming = nil
    end
end

return M

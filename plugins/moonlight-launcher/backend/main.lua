local json = require("json")
local logger = require("logger")
local millennium = require("millennium")
local moonlight = require("moonlight")
local safe_json = require("safe_json")
local settings = require("settings")

-- Must match frontend/version.ts and millennium.toml.
local VERSION = "0.1.0"

local function valid_appid(appid)
    return type(appid) == "number" and appid >= 1 and appid < 2 ^ 31 and appid == math.floor(appid)
end

-- Runs an action and turns its outcome into JSON: { code, detail }
local function outcome(action, work)
    local ok, code, detail = pcall(work)
    code = tostring(code)
    if not ok and not code:match("^[%a%-]+$") then code, detail = "failed", code end
    if code ~= "ok" and code ~= "working" then
        logger:info(string.format("%s: %s %s", action, code, tostring(detail or "")))
    end
    return json.encode({ code = code, detail = detail })
end

---@ffi
--- The version of this backend. Steam can load a newer menu while an older backend is still running.
---@return string
function get_version()
    return VERSION
end

---@ffi
--- Settings, the last list of games and the chosen matches, as JSON.
---@return string
function get_state()
    local ok, data = pcall(settings.get)
    if not ok then return json.encode({ code = "failed", detail = tostring(data) }) end
    local matches = {}
    for id, name in pairs(data.matches) do
        if type(name) == "string" then matches[#matches + 1] = { appid = tonumber(id), name = name } end
    end
    return json.encode({
        code = "ok",
        program = moonlight.program(),
        chosen = data.program,
        host = data.host,
        resolution = data.resolution,
        fps = data.fps,
        bitrate = data.bitrate,
        apps = #data.apps > 0 and data.apps or nil,
        listed_at = data.listed_at,
        matches = #matches > 0 and matches or nil,
    })
end

---@ffi
--- Saves the computer's name or address. Returns JSON: { code }
---@param host string
---@return string
function set_host(host)
    return outcome("Set computer", function()
        local valid = moonlight.valid_host(host)
        if not valid then return "bad-host" end
        local data = settings.get()
        if data.host ~= valid then
            data.host, data.apps, data.listed_at = valid, {}, nil
            settings.save()
        end
        return "ok"
    end)
end

---@ffi
--- Saves picture settings from JSON: { resolution, fps, bitrate }. Left out means Moonlight decides. Returns JSON: { code }
---@param quality string
---@return string
function set_quality(quality)
    return outcome("Set quality", function()
        local wanted = safe_json.decode(quality)
        if not wanted or not moonlight.valid_quality(wanted) then return "bad-quality" end
        local data = settings.get()
        data.resolution, data.fps, data.bitrate = wanted.resolution, wanted.fps, wanted.bitrate
        settings.save()
        return "ok"
    end)
end

---@ffi
--- Uses this Moonlight.exe, or looks in the usual places again if empty. Returns JSON: { code }
---@param path string
---@return string
function choose_program(path)
    return outcome("Choose Moonlight", function()
        local valid = nil
        if path ~= "" then
            valid = moonlight.usable_program(path)
            if not valid then return "not-moonlight" end
        end
        settings.get().program = valid
        settings.save()
        return "ok"
    end)
end

---@ffi
--- Remembers which entry of the list to use for a game; empty forgets it. Returns JSON: { code }
---@param appid number
---@param name string
---@return string
function set_match(appid, name)
    return outcome("Set match", function()
        if not valid_appid(appid) then return "failed" end
        if name ~= "" and not moonlight.listed(name) then return "not-listed" end
        settings.get().matches[tostring(appid)] = name ~= "" and name or nil
        settings.save()
        return "ok"
    end)
end

---@ffi
--- Starts asking the computer for its list of games. Returns JSON: { code }
---@return string
function start_list()
    return outcome("Start list", moonlight.start_list)
end

---@ffi
--- How that is going, as JSON: { code, detail }. "working" means ask again shortly.
---@return string
function poll_list()
    return outcome("List", moonlight.poll_list)
end

---@ffi
--- Opens Moonlight and starts an entry of the list. Returns JSON: { code }
---@param name string
---@return string
function start_stream(name)
    return outcome("Stream", function() return moonlight.start_stream(name) end)
end

---@ffi
--- Whether the stream started last is "open", "closed" or "failed", as JSON: { code }
---@return string
function check_stream()
    return outcome("Check stream", moonlight.check_stream)
end

---@ffi
--- Opens Moonlight's pairing window. Returns JSON: { code }
---@return string
function pair()
    return outcome("Pair", moonlight.pair)
end

return {
    on_load = function()
        logger:info("Moonlight Launcher loaded")
        millennium.ready()
    end,
    on_unload = function() moonlight.shut_down() end,
    on_frontend_loaded = function() end,
}

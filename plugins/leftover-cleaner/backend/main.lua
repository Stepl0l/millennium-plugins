local json = require("json")
local logger = require("logger")
local millennium = require("millennium")
local recycle = require("recycle")
local scanner = require("scanner")
local shaders = require("shaders")

-- Must match frontend/version.ts and millennium.toml.
local VERSION = "0.3.0"

-- How long one measuring call may run before handing control back to Millennium.
local STEP_MS = 120
local scan = { number = 0, items = {}, jobs = {} }

---@ffi
--- The version of this backend. Steam can load a newer page while an older backend is still running.
---@return string
function get_version()
    return VERSION
end

---@ffi
--- Lists leftovers without sizes, as JSON: { scan, items, problems }
---@return string
function start_scan()
    local ok, items, problems = pcall(scanner.find)
    if not ok then
        logger:error("Scan failed: " .. tostring(items))
        return json.encode({ error = tostring(items) })
    end
    scan = { number = scan.number + 1, items = items, jobs = {} }
    local reply = { scan = scan.number }
    -- Empty lists are left out: Lua cannot tell an empty list from an empty object.
    if #items > 0 then reply.items = items end
    if #problems > 0 then reply.problems = problems end
    return json.encode(reply)
end

---@ffi
--- Measures an item a little at a time. Call until done: { bytes, files, skipped, done }
---@param scan_number number
---@param item_id number
---@return string
function measure_item(scan_number, item_id)
    local item = scan.number == scan_number and scan.items[item_id]
    if not item or item.linked then return json.encode({ error = "unknown item" }) end
    local job = scan.jobs[item_id] or scanner.measure(item)
    scan.jobs[item_id] = job
    local ok, done = pcall(scanner.step, job, STEP_MS)
    if not ok then return json.encode({ error = tostring(done) }) end
    job.done = done
    return json.encode({ bytes = job.bytes, files = job.files, skipped = job.skipped, done = done })
end

-- True if a fresh look at the disk still finds exactly the leftover that was shown.
local function still_leftover(item)
    local wanted = table.concat(item.paths, "\n")
    for _, current in ipairs((scanner.find())) do
        if current.kind == item.kind and not current.linked and table.concat(current.paths, "\n") == wanted then
            return true
        end
    end
    return false
end

---@ffi
--- Moves one measured leftover to the Recycle Bin: { code }, where "ok" means it is confirmed there.
---@param scan_number number
---@param item_id number
---@return string
function remove_item(scan_number, item_id)
    local item = scan.number == scan_number and scan.items[item_id]
    local job = item and scan.jobs[item_id]
    if not item or item.linked or item.removed or not (job and job.done) then
        return json.encode({ code = "changed" })
    end
    local ok, code = pcall(function()
        if not still_leftover(item) then return "changed" end
        -- Measure again: the Recycle Bin check depends on the size being right.
        local fresh = scanner.measure(item)
        while not scanner.step(fresh, 1000) do end
        if fresh.bytes ~= job.bytes or fresh.files ~= job.files then return "changed" end
        return recycle.move(item.paths, fresh.bytes)
    end)
    if not ok then
        logger:error("Remove failed: " .. tostring(code))
        code = "failed"
    end
    if code == "ok" then item.removed = true end
    logger:info("Remove " .. item.name .. ": " .. code)
    return json.encode({ code = code })
end

local shader_scan = { number = 0, items = {}, jobs = {} }

---@ffi
--- Lists shader caches of installed games and the graphics driver, without sizes: { scan, items, problems }
---@return string
function start_shader_scan()
    local ok, items, problems = pcall(shaders.find)
    if not ok then
        logger:error("Shader cache scan failed: " .. tostring(items))
        return json.encode({ error = tostring(items) })
    end
    shader_scan = { number = shader_scan.number + 1, items = items, jobs = {} }
    local reply = { scan = shader_scan.number }
    if #items > 0 then reply.items = items end
    if #problems > 0 then reply.problems = problems end
    return json.encode(reply)
end

---@ffi
--- Measures a shader cache a little at a time. Call until done: { bytes, files, skipped, done }
---@param scan_number number
---@param item_id number
---@return string
function measure_shader_cache(scan_number, item_id)
    local item = shader_scan.number == scan_number and shader_scan.items[item_id]
    if not item or item.linked then return json.encode({ error = "unknown item" }) end
    local job = shader_scan.jobs[item_id] or scanner.measure({ paths = { item.folder } })
    shader_scan.jobs[item_id] = job
    local ok, done = pcall(scanner.step, job, STEP_MS)
    if not ok then return json.encode({ error = tostring(done) }) end
    -- Forget finished jobs, so asking again after clearing measures again.
    if done then shader_scan.jobs[item_id] = nil end
    return json.encode({ bytes = job.bytes, files = job.files, skipped = job.skipped, done = done })
end

---@ffi
--- Moves one shader cache to the Recycle Bin: { code, files, bytes, busy_files, busy_bytes }
---@param scan_number number
---@param item_id number
---@return string
function clear_shader_cache(scan_number, item_id)
    local item = shader_scan.number == scan_number and shader_scan.items[item_id]
    if not item then return json.encode({ code = "changed" }) end
    local ok, result = pcall(shaders.clear, item)
    if not ok then
        logger:error("Clearing a shader cache failed: " .. tostring(result))
        result = { code = "failed" }
    end
    logger:info("Clear " .. item.name .. ": " .. result.code)
    return json.encode(result)
end

return {
    on_load = function()
        logger:info("Leftover Cleaner loaded")
        millennium.ready()
    end,
    on_unload = function() end,
    on_frontend_loaded = function() end,
}

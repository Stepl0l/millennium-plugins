-- Turns PCGamingWiki path templates into folders that exist on this PC.
-- Wiki text is untrusted: only existing directories on a local drive are returned.
local fs = require("fs")
local utils = require("utils")

local M = {}
local MAX_RESULTS = 8

local function bases(ctx)
    local profile = utils.getenv("USERPROFILE")
    local documents = {}
    -- Documents is often redirected into OneDrive, so try both.
    for _, root in ipairs({ utils.getenv("OneDrive") or "", profile or "" }) do
        if root ~= "" then documents[#documents + 1] = root .. "\\Documents" end
    end
    local function one(value) return value and { value } or nil end
    return {
        ["game"] = one(ctx.install),
        ["steam"] = one(ctx.steam),
        ["uid"] = { ctx.account or "*" },
        ["appdata"] = one(utils.getenv("APPDATA")),
        ["localappdata"] = one(utils.getenv("LOCALAPPDATA")),
        ["programdata"] = one(utils.getenv("PROGRAMDATA")),
        ["public"] = one(utils.getenv("PUBLIC")),
        ["username"] = one(utils.getenv("USERNAME")),
        ["userprofile"] = one(profile),
        ["userprofile\\documents"] = documents,
        ["userprofile\\appdata\\locallow"] = one(profile and profile .. "\\AppData\\LocalLow"),
    }
end

-- One template can expand to several candidates (see Documents above).
local function expand(template, map)
    local first, last, name = template:find("{{%s*[Pp]%s*|%s*([^{}|]-)%s*}}")
    if not first then return { template } end
    local values = map[name:lower():gsub("/", "\\")]
    if not values then return {} end -- registry keys, other platforms
    local out = {}
    for _, value in ipairs(values) do
        local rest = expand(template:sub(last + 1), map)
        for _, tail in ipairs(rest) do
            out[#out + 1] = template:sub(1, first - 1) .. value .. tail
        end
    end
    return out
end

local function is_safe(path)
    if not path:match("^%a:\\[^\\]") then return false end -- also rejects \\server\share
    if path:find('[%c<>|"{}]') or path:find(":", 3, true) then return false end
    for part in path:gmatch("[^\\]+") do
        if part:match("^%.+$") then return false end
    end
    return true
end

local function glob(part)
    local pattern = part:lower():gsub("[%^%$%(%)%%%.%[%]%+%-]", "%%%0")
    return "^" .. pattern:gsub("%*", ".*"):gsub("%?", ".") .. "$"
end

-- Follows the path one folder at a time so that wildcards can match.
local function resolve(path)
    local parts = {}
    for part in path:gmatch("[^\\]+") do parts[#parts + 1] = part end
    local current = { parts[1] .. "\\" }
    for i = 2, #parts do
        local part, after = parts[i], {}
        for _, dir in ipairs(current) do
            if part:find("[%*%?]") then
                local pattern = glob(part)
                for _, entry in ipairs(fs.list(dir) or {}) do
                    if entry.name:lower():match(pattern) then
                        if entry.is_directory then
                            after[#after + 1] = fs.join(dir, entry.name)
                        elseif i == #parts then
                            after[#after + 1] = dir -- a file: use its folder
                        end
                    end
                end
            else
                local child = fs.join(dir, part)
                if fs.is_directory(child) then
                    after[#after + 1] = child
                elseif i == #parts and fs.exists(child) then
                    after[#after + 1] = dir
                end
            end
        end
        current = after
    end
    return current
end

function M.existing_folders(templates, ctx)
    local map, out, seen = bases(ctx), {}, {}
    for _, template in ipairs(templates) do
        for _, raw in ipairs(expand(template, map)) do
            local path = raw:gsub("/", "\\"):gsub("^(..)\\+", "%1\\"):gsub("\\+$", "")
            if is_safe(path) then
                for _, folder in ipairs(resolve(path)) do
                    local key = folder:lower()
                    if not seen[key] and #out < MAX_RESULTS then
                        seen[key] = true
                        out[#out + 1] = folder
                    end
                end
            end
        end
    end
    return out
end

return M

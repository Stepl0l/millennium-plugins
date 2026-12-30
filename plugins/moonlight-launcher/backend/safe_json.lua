-- Reads JSON in plain Lua. Millennium's own json.decode crashes the whole plugin backend on empty or
-- cut-off text (seen in 3.10.0), and pcall cannot catch that, so it must never see untrusted text.
local M = {}

local ESCAPES = { b = "\b", f = "\f", n = "\n", r = "\r", t = "\t", ['"'] = '"', ["\\"] = "\\", ["/"] = "/" }
local WORDS = { { "true", true }, { "false", false }, { "null", nil } }
local MAX_DEPTH = 60

local function bad() error("invalid JSON", 0) end

local function utf8_char(n)
    local floor, char = math.floor, string.char
    if n < 0x80 then return char(n) end
    if n < 0x800 then return char(0xC0 + floor(n / 64), 0x80 + n % 64) end
    if n < 0x10000 then return char(0xE0 + floor(n / 4096), 0x80 + floor(n / 64) % 64, 0x80 + n % 64) end
    return char(0xF0 + floor(n / 262144), 0x80 + floor(n / 4096) % 64, 0x80 + floor(n / 64) % 64, 0x80 + n % 64)
end

local function read_string(text, i)
    local out = {}
    while true do
        local stop = text:find('["\\]', i)
        if not stop then bad() end
        out[#out + 1] = text:sub(i, stop - 1)
        if text:sub(stop, stop) == '"' then return table.concat(out), stop + 1 end
        local kind = text:sub(stop + 1, stop + 1)
        if kind == "u" then
            local code = tonumber(text:match("^%x%x%x%x", stop + 2) or bad(), 16)
            i = stop + 6
            if code >= 0xD800 and code < 0xDC00 then
                local low = tonumber(text:match("^\\u([dD][c-fC-F]%x%x)", i) or bad(), 16)
                code, i = 0x10000 + (code - 0xD800) * 1024 + low - 0xDC00, i + 6
            end
            out[#out + 1] = utf8_char(code)
        else
            out[#out + 1] = ESCAPES[kind] or bad()
            i = stop + 2
        end
    end
end

local function skip(text, i) return text:find("[^ \t\r\n]", i) or bad() end

local read_value
local function read_group(text, i, depth, close, read_item)
    local out, n = {}, 0
    i = skip(text, i)
    if text:sub(i, i) == close then return out, i + 1 end
    while true do
        n = n + 1
        i = skip(text, read_item(out, n, i, depth))
        local mark = text:sub(i, i)
        if mark == close then return out, i + 1 end
        if mark ~= "," then bad() end
        i = skip(text, i + 1)
    end
end

function read_value(text, i, depth)
    if depth > MAX_DEPTH then bad() end
    i = skip(text, i)
    local first = text:sub(i, i)
    if first == '"' then return read_string(text, i + 1) end
    if first == "[" then
        return read_group(text, i + 1, depth, "]", function(out, n, at)
            out[n], at = read_value(text, at, depth + 1)
            return at
        end)
    end
    if first == "{" then
        return read_group(text, i + 1, depth, "}", function(out, _, at)
            if text:sub(at, at) ~= '"' then bad() end
            local key
            key, at = read_string(text, at + 1)
            at = skip(text, at)
            if text:sub(at, at) ~= ":" then bad() end
            out[key], at = read_value(text, at + 1, depth + 1)
            return at
        end)
    end
    for _, word in ipairs(WORDS) do
        if text:sub(i, i + #word[1] - 1) == word[1] then return word[2], i + #word[1] end
    end
    local number = text:match("^-?%d+%.?%d*[eE]?[+-]?%d*", i)
    return tonumber(number or bad()) or bad(), i + #number
end

-- Returns the decoded table, or nil if the text is missing, damaged or not an object or list.
function M.decode(text)
    if type(text) ~= "string" then return nil end
    local ok, value, after = pcall(read_value, text, 1, 0)
    if not ok or type(value) ~= "table" or text:find("[^ \t\r\n]", after) then return nil end
    return value
end

return M

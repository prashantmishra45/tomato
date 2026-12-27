-- Scripts do not roll back earlier commands on type errors. Check both before writing.
for i = 1, 2 do
    local kind = redis.call('TYPE', KEYS[i]).ok
    if kind ~= 'none' and kind ~= 'zset' then
        return redis.error_reply('Unexpected location key type')
    end
end
local time = redis.call('TIME')
local now = time[1] * 1000 + math.floor(time[2] / 1000)
-- Guard against small backward wall-clock steps (e.g. NTP/VM slew) without letting far-future scores stick.
local existing = tonumber(redis.call('ZSCORE', KEYS[2], ARGV[1]))
if existing and existing > now and (existing - now) <= 5000 then
    now = existing
end
redis.call('GEOADD', KEYS[1], ARGV[2], ARGV[3], ARGV[1])
redis.call('ZADD', KEYS[2], now, ARGV[1])
return now

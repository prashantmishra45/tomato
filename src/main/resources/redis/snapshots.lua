-- Bounded member list. Return bulk strings for precision and skip incomplete pairs.
local time = redis.call('TIME')
local positions = redis.call('GEOPOS', KEYS[1], unpack(ARGV))
local seen = redis.call('ZMSCORE', KEYS[2], unpack(ARGV))
local result = {tostring(time[1] * 1000 + math.floor(time[2] / 1000))}
for i, id in ipairs(ARGV) do
    if positions[i] and seen[i] then
        table.insert(result, id)
        table.insert(result, positions[i][1])
        table.insert(result, positions[i][2])
        table.insert(result, seen[i])
    end
end
return result

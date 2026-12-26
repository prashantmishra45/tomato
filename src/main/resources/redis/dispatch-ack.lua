if redis.call('XACK',KEYS[1],'tomato-dispatch-workers',ARGV[1]) == 1 then
    return redis.call('XDEL',KEYS[1],ARGV[1])
end
return 0

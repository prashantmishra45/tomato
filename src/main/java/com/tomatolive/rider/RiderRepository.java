package com.tomatolive.rider;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import java.util.Collection;
import java.util.List;
import java.util.UUID;

public interface RiderRepository extends JpaRepository<Rider, UUID> {
    @Query("select count(r) > 0 from Rider r where r.id = :id and r.user.role = com.tomatolive.user.Role.RIDER")
    boolean hasRiderProfile(UUID id);

    @Query("""
            select r from Rider r where r.id in :ids and r.user.role = com.tomatolive.user.Role.RIDER
            and r.activeAssignments >= 0 and r.activeAssignments < r.capacity
            """)
    List<Rider> availableAmong(Collection<UUID> ids);
}

package com.okari.consumereminder.data

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Update
import kotlinx.coroutines.flow.Flow

@Dao
interface QueueDao {
    @Insert(onConflict = OnConflictStrategy.ABORT)
    suspend fun insert(entity: QueueEntity)

    @Update
    suspend fun update(entity: QueueEntity)

    @Query("SELECT * FROM payment_queue WHERE sourceKeyDigest = :digest LIMIT 1")
    suspend fun findBySourceKeyDigest(digest: String): QueueEntity?

    @Query("SELECT * FROM payment_queue WHERE eventId = :eventId LIMIT 1")
    suspend fun findByEventId(eventId: String): QueueEntity?

    @Query(
        "SELECT * FROM payment_queue WHERE state IN ('PENDING', 'ERROR') " +
            "ORDER BY capturedAt ASC LIMIT :limit",
    )
    suspend fun pending(limit: Int): List<QueueEntity>

    @Query("SELECT * FROM payment_queue ORDER BY capturedAt DESC LIMIT :limit")
    fun observeRecent(limit: Int = 50): Flow<List<QueueEntity>>

    @Query("SELECT COUNT(*) FROM payment_queue WHERE state IN ('PENDING', 'ERROR')")
    fun observePendingCount(): Flow<Int>

    @Query("SELECT COUNT(*) FROM payment_queue WHERE state IN ('PENDING', 'ERROR')")
    suspend fun pendingCount(): Int

    @Query(
        "UPDATE payment_queue SET state = 'UPLOADED', uploadedAt = :uploadedAt, " +
            "lastErrorCode = NULL WHERE eventId IN (:eventIds)",
    )
    suspend fun markUploaded(eventIds: List<String>, uploadedAt: Long)

    @Query(
        "UPDATE payment_queue SET state = 'ERROR', attemptCount = attemptCount + 1, " +
            "lastErrorCode = :errorCode WHERE eventId IN (:eventIds)",
    )
    suspend fun markFailed(eventIds: List<String>, errorCode: String)

    @Query("SELECT * FROM payment_queue WHERE state = 'UPLOADED' AND uploadedAt < :cutoff")
    suspend fun uploadedBefore(cutoff: Long): List<QueueEntity>

    @Query("DELETE FROM payment_queue WHERE eventId = :eventId")
    suspend fun delete(eventId: String)
}

package com.jarvis.operator.memory

import android.content.Context
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase

@Entity(tableName = "contact_aliases")
data class ContactAliasEntity(
    @PrimaryKey val aliasLower: String,
    val contactDisplayName: String,
    val updatedAtMs: Long = System.currentTimeMillis()
)

@Entity(tableName = "reminders")
data class ReminderEntity(
    @PrimaryKey val id: String,
    val title: String,
    val whenText: String,
    val createdAtMs: Long = System.currentTimeMillis()
)

@Entity(tableName = "task_logs")
data class TaskLogEntity(
    @PrimaryKey val id: String,
    val spokenCommand: String,
    val toolUsed: String,
    val status: String,
    val evidence: String,
    val timestampMs: Long = System.currentTimeMillis()
)

@Dao
interface JarvisMemoryDao {
    @Query("SELECT * FROM contact_aliases ORDER BY aliasLower ASC")
    suspend fun getAllAliases(): List<ContactAliasEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertAlias(alias: ContactAliasEntity)

    @Query("DELETE FROM contact_aliases WHERE aliasLower = :aliasLower")
    suspend fun deleteAlias(aliasLower: String)

    @Query("SELECT * FROM reminders ORDER BY createdAtMs DESC")
    suspend fun getAllReminders(): List<ReminderEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertReminder(reminder: ReminderEntity)

    @Query("DELETE FROM reminders WHERE title LIKE '%' || :keyword || '%'")
    suspend fun deleteReminderByKeyword(keyword: String)

    @Query("SELECT * FROM task_logs ORDER BY timestampMs DESC LIMIT 50")
    suspend fun getRecentTaskLogs(): List<TaskLogEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertTaskLog(log: TaskLogEntity)

    @Query("DELETE FROM contact_aliases")
    suspend fun clearAliases()

    @Query("DELETE FROM reminders")
    suspend fun clearReminders()

    @Query("DELETE FROM task_logs")
    suspend fun clearTaskLogs()
}

@Database(
    entities = [ContactAliasEntity::class, ReminderEntity::class, TaskLogEntity::class],
    version = 1,
    exportSchema = false
)
abstract class JarvisRoomDatabase : RoomDatabase() {
    abstract fun memoryDao(): JarvisMemoryDao

    companion object {
        @Volatile
        private var INSTANCE: JarvisRoomDatabase? = null

        fun getInstance(context: Context): JarvisRoomDatabase {
            return INSTANCE ?: synchronized(this) {
                Room.databaseBuilder(
                    context.applicationContext,
                    JarvisRoomDatabase::class.java,
                    "jarvis_personal_memory.db"
                ).build().also { INSTANCE = it }
            }
        }
    }
}

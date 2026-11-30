import { Kysely } from 'kysely'

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .alterTable('discussion_rooms')
    .addColumn('icon', 'varchar(16)')
    .execute()

  await db.schema
    .alterTable('discussion_rooms')
    .addColumn('description', 'text')
    .execute()

  await db.schema
    .alterTable('discussion_rooms')
    .addUniqueConstraint('discussion_rooms_community_name_unique', ['community_id', 'name'])
    .execute()

  await db.schema
    .createIndex('chat_messages_room_sent_idx')
    .on('chat_messages')
    .columns(['room_id', 'sent_at'])
    .execute()
}

export async function down(db: Kysely<any>): Promise<void> {
  await db.schema.dropIndex('chat_messages_room_sent_idx').ifExists().execute()

  await db.schema
    .alterTable('discussion_rooms')
    .dropConstraint('discussion_rooms_community_name_unique')
    .execute()

  await db.schema.alterTable('discussion_rooms').dropColumn('description').execute()
  await db.schema.alterTable('discussion_rooms').dropColumn('icon').execute()
}
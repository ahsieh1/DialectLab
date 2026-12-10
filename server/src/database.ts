import * as path from 'path'
import { Pool } from 'pg'
import {
  Kysely,
  PostgresDialect,
  Generated,
  ColumnType,
  Selectable,
  Insertable,
  Updateable,
} from 'kysely'
import * as dotenv from 'dotenv'

dotenv.config({ path: path.resolve(__dirname, '../.env') })
dotenv.config()

const isProduction = process.env.NODE_ENV === 'production'

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 10,
  ssl: isProduction ? { rejectUnauthorized: false } : undefined,
})

const dialect = new PostgresDialect({
  pool,
})

export type Proficiency = 'beginner' | 'intermediate' | 'advanced' | 'master' | 'native'
export type RoomType = 'text' | 'voice'
export type RoleType = 'learner' | 'teacher'

export interface UserTable {
  id: Generated<number>
  username: string
  email: string
  pass_hash: string
  created_at: ColumnType<Date, string | undefined, never>
  last_active_at: ColumnType<Date, string | undefined, string | Date>
}

export type User = Selectable<UserTable>
export type NewUser = Insertable<UserTable>
export type UserUpdate = Updateable<UserTable>

export interface LanguageTable {
  id: Generated<number>
  name: string
  iso_code: string
}

export interface TopicsTable {
  id: Generated<number>
  name: string
}

export interface UserLanguagesTable {
  user_id: number
  language_id: number
  proficiency_level: Proficiency | null
  role: RoleType
}

export interface CommunitiesTable {
  id: Generated<number>
  language_id: number
  name: string
  description: string | null
  created_at: ColumnType<Date, string | undefined, never>
  target_proficiency: Proficiency | null
}

export interface CommunityMembershipsTable {
  community_id: number
  user_id: number
  role: RoleType
  joined_at: ColumnType<Date, string | undefined, never>
}

export interface DiscussionRoomsTable {
    id: Generated<number>
    community_id: number
    name: string
    topic_id: number | null
    room_type: RoomType
    required_proficiency: Proficiency | null
    icon: string | null
    description: string | null
  }

export interface ChatMessagesTable {
  id: Generated<number>
  room_id: number
  sender_id: number
  content: string
  sent_at: ColumnType<Date, string | undefined, never>
}

export interface PracticeSessionsTable {
  id: Generated<number>
  room_id: number
  host_id: number
  title: string
  topic_id: number | null
  target_proficiency: Proficiency | null
  started_at: ColumnType<Date, string | undefined, never>
  ended_at: ColumnType<Date | null, string | null | undefined, string | null>
}

export interface SessionParticipantsTable {
  session_id: number
  user_id: number
  joined_at: ColumnType<Date, string | undefined, never>
  left_at: ColumnType<Date | null, string | null | undefined, string | null>
}

export interface PasswordResetTokensTable {
  id: Generated<number>
  user_id: number
  token_hash: string
  expires_at: ColumnType<Date, string | Date, string | Date>
  created_at: ColumnType<Date, string | undefined, never>
}

export interface Database {
  users: UserTable // 001
  languages: LanguageTable // 002
  topics: TopicsTable // 003
  user_languages: UserLanguagesTable // 004
  communities: CommunitiesTable // 005
  community_memberships: CommunityMembershipsTable // 006
  discussion_rooms: DiscussionRoomsTable // 007
  chat_messages: ChatMessagesTable // 008
  practice_sessions: PracticeSessionsTable // 009
  session_participants: SessionParticipantsTable // 010
  password_reset_tokens: PasswordResetTokensTable // 011
}

export const db = new Kysely<Database>({
  dialect,
})

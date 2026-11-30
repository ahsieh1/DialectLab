import { Kysely } from 'kysely'

// Codes match what the client uses in its URLs (/chat/es) and language cards.
const LANGUAGES = [
  { name: 'Spanish', iso_code: 'ES' },
  { name: 'French', iso_code: 'FR' },
  { name: 'Japanese', iso_code: 'JP' },
  { name: 'Mandarin', iso_code: 'CN' },
  { name: 'German', iso_code: 'DE' },
  { name: 'Portuguese', iso_code: 'BR' },
  { name: 'Arabic', iso_code: 'SA' },
  { name: 'Korean', iso_code: 'KR' },
]

// Same default channels as the client's mock data.
const CHANNELS = [
  { name: 'general', icon: '💬', description: 'General discussion for all topics' },
  { name: 'introductions', icon: '👋', description: 'Introduce yourself to the community' },
  { name: 'grammar-help', icon: '📘', description: 'Grammar questions and explanations' },
  { name: 'vocabulary', icon: '📝', description: 'Word of the day, vocab tips and tricks' },
  { name: 'culture', icon: '🎭', description: 'Cultural insights and traditions' },
  { name: 'pronunciation', icon: '🎙️', description: 'Pronunciation practice and tips' },
  { name: 'resources', icon: '📚', description: 'Useful learning resources and tools' },
]

export async function up(db: Kysely<any>): Promise<void> {
  const languages = await db
    .insertInto('languages')
    .values(LANGUAGES)
    .returning(['id', 'name'])
    .execute()

  const communities = await db
    .insertInto('communities')
    .values(
      languages.map((lang) => ({
        language_id: lang.id,
        name: `${lang.name} Community`,
        description: `Practice ${lang.name} with learners and helpers.`,
      }))
    )
    .returning(['id'])
    .execute()

  await db
    .insertInto('discussion_rooms')
    .values(
      communities.flatMap((community) =>
        CHANNELS.map((channel) => ({
          community_id: community.id,
          name: channel.name,
          icon: channel.icon,
          description: channel.description,
          room_type: 'text',
        }))
      )
    )
    .execute()
}

export async function down(db: Kysely<any>): Promise<void> {
  const codes = LANGUAGES.map((lang) => lang.iso_code)
  const languageIds = db.selectFrom('languages').select('id').where('iso_code', 'in', codes)
  const communityIds = db.selectFrom('communities').select('id').where('language_id', 'in', languageIds)

  await db.deleteFrom('discussion_rooms').where('community_id', 'in', communityIds).execute()
  await db.deleteFrom('communities').where('language_id', 'in', languageIds).execute()
  await db.deleteFrom('languages').where('iso_code', 'in', codes).execute()
}
import { sqliteTable, text, integer } from 'drizzle-orm/sqlite-core';
export const ledgers=sqliteTable('ledgers',{
  userId:text('user_id').primaryKey(),
  revision:integer('revision').notNull(),
  bookJson:text('book_json').notNull(),
  updatedAt:text('updated_at').notNull()
});

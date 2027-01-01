import type { MigrationInterface, QueryRunner } from 'typeorm'

export class VideoBookmarks1799020800000 implements MigrationInterface {
  name = 'VideoBookmarks1799020800000'

  async up(queryRunner: QueryRunner): Promise<void> {
    // DB_SYNCHRONIZE may have added it already.
    if (await queryRunner.hasColumn('media', 'bookmarks')) return
    await queryRunner.query('ALTER TABLE `media` ADD `bookmarks` text NULL AFTER `size`')
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE `media` DROP COLUMN `bookmarks`')
  }
}

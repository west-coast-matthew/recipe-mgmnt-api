import type { MigrationInterface, QueryRunner } from 'typeorm'

/** Techniques, their topics and steps, and links to them from dishes and media. Only adds. */
export class Techniques1799107200000 implements MigrationInterface {
  name = 'Techniques1799107200000'

  async up(queryRunner: QueryRunner): Promise<void> {
    // DB_SYNCHRONIZE may have added any of these already.
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS \`technique_topics\` (
        \`id\` char(36) NOT NULL,
        \`name\` varchar(80) NOT NULL,
        \`parentId\` char(36) NULL,
        \`createdAt\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updatedAt\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        INDEX \`IDX_technique_topics_parentId\` (\`parentId\`),
        PRIMARY KEY (\`id\`),
        CONSTRAINT \`FK_technique_topics_parentId\` FOREIGN KEY (\`parentId\`) REFERENCES \`technique_topics\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS \`techniques\` (
        \`id\` char(36) NOT NULL,
        \`name\` varchar(200) NOT NULL,
        \`description\` text NULL,
        \`topicId\` char(36) NULL,
        \`createdAt\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updatedAt\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        INDEX \`IDX_techniques_topicId\` (\`topicId\`),
        PRIMARY KEY (\`id\`),
        CONSTRAINT \`FK_techniques_topicId\` FOREIGN KEY (\`topicId\`) REFERENCES \`technique_topics\`(\`id\`) ON DELETE SET NULL ON UPDATE NO ACTION
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS \`technique_steps\` (
        \`techniqueId\` char(36) NOT NULL,
        \`position\` int UNSIGNED NOT NULL,
        \`id\` char(36) NOT NULL,
        \`section\` varchar(200) NULL,
        \`text\` text NOT NULL,
        PRIMARY KEY (\`techniqueId\`, \`position\`),
        CONSTRAINT \`FK_technique_steps_techniqueId\` FOREIGN KEY (\`techniqueId\`) REFERENCES \`techniques\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
    if (!(await queryRunner.hasColumn('dishes', 'techniqueId')))
      await queryRunner.query(`
        ALTER TABLE \`dishes\`
          ADD \`techniqueId\` char(36) NULL AFTER \`cuisineId\`,
          ADD INDEX \`IDX_dishes_techniqueId\` (\`techniqueId\`),
          ADD CONSTRAINT \`FK_dishes_techniqueId\` FOREIGN KEY (\`techniqueId\`) REFERENCES \`techniques\`(\`id\`) ON DELETE SET NULL ON UPDATE NO ACTION
      `)
    if (!(await queryRunner.hasColumn('media', 'techniqueId')))
      await queryRunner.query(`
        ALTER TABLE \`media\`
          ADD \`techniqueId\` char(36) NULL AFTER \`recipeId\`,
          ADD INDEX \`IDX_media_techniqueId\` (\`techniqueId\`),
          ADD CONSTRAINT \`FK_media_techniqueId\` FOREIGN KEY (\`techniqueId\`) REFERENCES \`techniques\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION
      `)
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    // Without their technique these rows would belong to nothing. Their files stay on the asset server.
    await queryRunner.query('DELETE FROM `media` WHERE `techniqueId` IS NOT NULL')
    await queryRunner.query('ALTER TABLE `media` DROP FOREIGN KEY `FK_media_techniqueId`')
    await queryRunner.query('ALTER TABLE `media` DROP COLUMN `techniqueId`')
    await queryRunner.query('ALTER TABLE `dishes` DROP FOREIGN KEY `FK_dishes_techniqueId`')
    await queryRunner.query('ALTER TABLE `dishes` DROP COLUMN `techniqueId`')
    await queryRunner.query('DROP TABLE `technique_steps`')
    await queryRunner.query('DROP TABLE `techniques`')
    await queryRunner.query('DROP TABLE `technique_topics`')
  }
}

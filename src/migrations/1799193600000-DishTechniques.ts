import type { MigrationInterface, QueryRunner } from 'typeorm'

/** Lets a dish build on several techniques. Keeps the links made when it could have only one. */
export class DishTechniques1799193600000 implements MigrationInterface {
  name = 'DishTechniques1799193600000'

  async up(queryRunner: QueryRunner): Promise<void> {
    // DB_SYNCHRONIZE may have added the table, or dropped the column, already.
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS \`dish_techniques\` (
        \`dishId\` char(36) NOT NULL,
        \`techniqueId\` char(36) NOT NULL,
        INDEX \`IDX_dish_techniques_techniqueId\` (\`techniqueId\`),
        PRIMARY KEY (\`dishId\`, \`techniqueId\`),
        CONSTRAINT \`FK_dish_techniques_dishId\` FOREIGN KEY (\`dishId\`) REFERENCES \`dishes\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT \`FK_dish_techniques_techniqueId\` FOREIGN KEY (\`techniqueId\`) REFERENCES \`techniques\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
    if (!(await queryRunner.hasColumn('dishes', 'techniqueId'))) return
    await queryRunner.query('INSERT IGNORE INTO `dish_techniques` (`dishId`, `techniqueId`) SELECT `id`, `techniqueId` FROM `dishes` WHERE `techniqueId` IS NOT NULL')
    await queryRunner.query('ALTER TABLE `dishes` DROP FOREIGN KEY `FK_dishes_techniqueId`')
    await queryRunner.query('ALTER TABLE `dishes` DROP COLUMN `techniqueId`')
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`dishes\`
        ADD \`techniqueId\` char(36) NULL AFTER \`cuisineId\`,
        ADD INDEX \`IDX_dishes_techniqueId\` (\`techniqueId\`),
        ADD CONSTRAINT \`FK_dishes_techniqueId\` FOREIGN KEY (\`techniqueId\`) REFERENCES \`techniques\`(\`id\`) ON DELETE SET NULL ON UPDATE NO ACTION
    `)
    // Only one fits; the others are lost.
    await queryRunner.query('UPDATE `dishes` d SET d.`techniqueId` = (SELECT MIN(l.`techniqueId`) FROM `dish_techniques` l WHERE l.`dishId` = d.`id`)')
    await queryRunner.query('DROP TABLE `dish_techniques`')
  }
}

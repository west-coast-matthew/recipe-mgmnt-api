import type { MigrationInterface, QueryRunner } from 'typeorm'

/** Gives steps an id of their own, so that media can belong to one. Only adds columns. */
export class StepMedia1798934400000 implements MigrationInterface {
  name = 'StepMedia1798934400000'

  async up(queryRunner: QueryRunner): Promise<void> {
    // DB_SYNCHRONIZE may have added either column already, without filling in the ids.
    if (!(await queryRunner.hasColumn('recipe_steps', 'id'))) await queryRunner.query("ALTER TABLE `recipe_steps` ADD `id` char(36) NOT NULL DEFAULT ''")
    await queryRunner.query("UPDATE `recipe_steps` SET `id` = UUID() WHERE `id` = ''")
    await queryRunner.query('ALTER TABLE `recipe_steps` MODIFY `id` char(36) NOT NULL')
    if (!(await queryRunner.hasColumn('media', 'stepId'))) await queryRunner.query('ALTER TABLE `media` ADD `stepId` char(36) NULL AFTER `recipeId`')
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE `media` DROP COLUMN `stepId`')
    await queryRunner.query('ALTER TABLE `recipe_steps` DROP COLUMN `id`')
  }
}

import type { MigrationInterface, QueryRunner } from 'typeorm'

export class InitialSchema1767052800000 implements MigrationInterface {
  name = 'InitialSchema1767052800000'

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`cuisines\` (
        \`id\` char(36) NOT NULL,
        \`name\` varchar(80) NOT NULL,
        \`parentId\` char(36) NULL,
        \`createdAt\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updatedAt\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        INDEX \`IDX_cuisines_parentId\` (\`parentId\`),
        PRIMARY KEY (\`id\`),
        CONSTRAINT \`FK_cuisines_parentId\` FOREIGN KEY (\`parentId\`) REFERENCES \`cuisines\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
    await queryRunner.query(`
      CREATE TABLE \`dishes\` (
        \`id\` char(36) NOT NULL,
        \`name\` varchar(200) NOT NULL,
        \`description\` varchar(2000) NULL,
        \`notes\` mediumtext NULL,
        \`cuisineId\` char(36) NULL,
        \`rating\` tinyint UNSIGNED NOT NULL DEFAULT 0,
        \`primaryRecipeId\` char(36) NULL,
        \`createdAt\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updatedAt\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        INDEX \`IDX_dishes_cuisineId\` (\`cuisineId\`),
        PRIMARY KEY (\`id\`),
        CONSTRAINT \`FK_dishes_cuisineId\` FOREIGN KEY (\`cuisineId\`) REFERENCES \`cuisines\`(\`id\`) ON DELETE SET NULL ON UPDATE NO ACTION
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
    await queryRunner.query(`
      CREATE TABLE \`dish_keywords\` (
        \`dishId\` char(36) NOT NULL,
        \`keyword\` varchar(50) NOT NULL,
        INDEX \`IDX_dish_keywords_keyword\` (\`keyword\`),
        PRIMARY KEY (\`dishId\`, \`keyword\`),
        CONSTRAINT \`FK_dish_keywords_dishId\` FOREIGN KEY (\`dishId\`) REFERENCES \`dishes\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
    await queryRunner.query(`
      CREATE TABLE \`recipes\` (
        \`id\` char(36) NOT NULL,
        \`dishId\` char(36) NOT NULL,
        \`title\` varchar(200) NOT NULL,
        \`summary\` varchar(2000) NULL,
        \`sourceUrl\` varchar(2000) NULL,
        \`sourceName\` varchar(200) NULL,
        \`servings\` int UNSIGNED NULL,
        \`prepMinutes\` int UNSIGNED NULL,
        \`cookMinutes\` int UNSIGNED NULL,
        \`totalMinutes\` int UNSIGNED NULL,
        \`rating\` tinyint UNSIGNED NOT NULL DEFAULT 0,
        \`notes\` mediumtext NULL,
        \`createdAt\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updatedAt\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        INDEX \`IDX_recipes_dishId\` (\`dishId\`),
        PRIMARY KEY (\`id\`),
        CONSTRAINT \`FK_recipes_dishId\` FOREIGN KEY (\`dishId\`) REFERENCES \`dishes\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
    await queryRunner.query(`
      CREATE TABLE \`recipe_ingredients\` (
        \`id\` char(36) NOT NULL,
        \`recipeId\` char(36) NOT NULL,
        \`position\` int UNSIGNED NOT NULL,
        \`section\` varchar(200) NULL,
        \`text\` varchar(500) NOT NULL,
        \`quantity\` decimal(12,4) NULL,
        \`quantityMax\` decimal(12,4) NULL,
        \`unit\` varchar(20) NULL,
        \`item\` varchar(500) NOT NULL,
        \`note\` varchar(500) NULL,
        INDEX \`IDX_recipe_ingredients_recipeId\` (\`recipeId\`),
        PRIMARY KEY (\`id\`),
        CONSTRAINT \`FK_recipe_ingredients_recipeId\` FOREIGN KEY (\`recipeId\`) REFERENCES \`recipes\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
    await queryRunner.query(`
      CREATE TABLE \`recipe_steps\` (
        \`recipeId\` char(36) NOT NULL,
        \`position\` int UNSIGNED NOT NULL,
        \`section\` varchar(200) NULL,
        \`text\` text NOT NULL,
        PRIMARY KEY (\`recipeId\`, \`position\`),
        CONSTRAINT \`FK_recipe_steps_recipeId\` FOREIGN KEY (\`recipeId\`) REFERENCES \`recipes\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
    await queryRunner.query(`
      CREATE TABLE \`media\` (
        \`id\` char(36) NOT NULL,
        \`dishId\` char(36) NULL,
        \`recipeId\` char(36) NULL,
        \`kind\` varchar(10) NOT NULL,
        \`provider\` varchar(40) NOT NULL,
        \`storageKey\` varchar(255) NULL,
        \`url\` varchar(2000) NULL,
        \`caption\` varchar(300) NULL,
        \`fileName\` varchar(255) NULL,
        \`mimeType\` varchar(150) NULL,
        \`size\` bigint UNSIGNED NULL,
        \`createdAt\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        INDEX \`IDX_media_dishId\` (\`dishId\`),
        INDEX \`IDX_media_recipeId\` (\`recipeId\`),
        PRIMARY KEY (\`id\`),
        CONSTRAINT \`FK_media_dishId\` FOREIGN KEY (\`dishId\`) REFERENCES \`dishes\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT \`FK_media_recipeId\` FOREIGN KEY (\`recipeId\`) REFERENCES \`recipes\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
    await queryRunner.query(`
      CREATE TABLE \`meal_plan_entries\` (
        \`id\` char(36) NOT NULL,
        \`date\` date NOT NULL,
        \`slot\` varchar(10) NOT NULL,
        \`recipeId\` char(36) NOT NULL,
        \`servings\` int UNSIGNED NULL,
        \`note\` varchar(300) NULL,
        \`createdAt\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        INDEX \`IDX_meal_plan_entries_date\` (\`date\`),
        INDEX \`IDX_meal_plan_entries_recipeId\` (\`recipeId\`),
        PRIMARY KEY (\`id\`),
        CONSTRAINT \`FK_meal_plan_entries_recipeId\` FOREIGN KEY (\`recipeId\`) REFERENCES \`recipes\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
    await queryRunner.query(`
      CREATE TABLE \`shopping_lists\` (
        \`id\` char(36) NOT NULL,
        \`name\` varchar(200) NOT NULL,
        \`createdAt\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updatedAt\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
    await queryRunner.query(`
      CREATE TABLE \`shopping_list_items\` (
        \`id\` char(36) NOT NULL,
        \`listId\` char(36) NOT NULL,
        \`position\` int UNSIGNED NOT NULL,
        \`item\` varchar(500) NOT NULL,
        \`quantity\` decimal(12,4) NULL,
        \`unit\` varchar(20) NULL,
        \`checked\` tinyint NOT NULL DEFAULT 0,
        \`sources\` mediumtext NOT NULL,
        INDEX \`IDX_shopping_list_items_listId\` (\`listId\`),
        PRIMARY KEY (\`id\`),
        CONSTRAINT \`FK_shopping_list_items_listId\` FOREIGN KEY (\`listId\`) REFERENCES \`shopping_lists\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE `shopping_list_items`')
    await queryRunner.query('DROP TABLE `shopping_lists`')
    await queryRunner.query('DROP TABLE `meal_plan_entries`')
    await queryRunner.query('DROP TABLE `media`')
    await queryRunner.query('DROP TABLE `recipe_steps`')
    await queryRunner.query('DROP TABLE `recipe_ingredients`')
    await queryRunner.query('DROP TABLE `recipes`')
    await queryRunner.query('DROP TABLE `dish_keywords`')
    await queryRunner.query('DROP TABLE `dishes`')
    await queryRunner.query('DROP TABLE `cuisines`')
  }
}

import dotenv from 'dotenv'

/*
 * Loads the dotenv file shared with recipe-mgmnt-ui. DOTENV_CONFIG_PATH overrides its location
 * (bin/startup.sh and ecosystem.config.js set it from ENV_FILE).
 * Variables already set in the environment win over the file.
 */
const ENV_FILE = '/etc/app-configs/recipe-mgmnt/.env'
dotenv.config({ path: process.env.DOTENV_CONFIG_PATH ?? ENV_FILE, quiet: true })

const str = (key: string, fallback?: string): string => {
  const value = process.env[key]
  if (value !== undefined && value !== '') return value
  if (fallback !== undefined) return fallback
  throw new Error(`Missing required environment variable ${key}`)
}

const int = (key: string, fallback: number): number => {
  const value = Number(process.env[key] ?? fallback)
  if (!Number.isInteger(value)) throw new Error(`Environment variable ${key} must be an integer`)
  return value
}

const bool = (key: string, fallback: boolean): boolean => {
  const value = process.env[key]
  return value === undefined || value === '' ? fallback : /^(1|true|yes)$/i.test(value)
}

const httpUrl = (key: string, fallback: string): string => {
  const value = str(key, fallback)
  if (!URL.canParse(value) || !/^https?:$/.test(new URL(value).protocol)) throw new Error(`Environment variable ${key} must be an http(s) address`)
  return value.replace(/\/+$/, '')
}

const dbType = str('DB_CONNECTION', 'mariadb')
if (dbType !== 'mariadb' && dbType !== 'mysql') {
  throw new Error(`DB_CONNECTION must be "mariadb" or "mysql", got "${dbType}"`)
}

export const config = {
  server: {
    host: str('HOST', '127.0.0.1'),
    port: int('PORT', 3003),
    /** Comma-separated list of allowed origins; "*" allows any. */
    corsOrigins: str('CORS_ORIGIN', 'http://127.0.0.1:5177,http://localhost:5177,http://127.0.0.1:5178,http://localhost:5178')
      .split(',')
      .map((s) => s.trim()),
  },
  /** The digital asset management server (dam-api), which keeps uploaded images and videos. */
  dam: {
    /** Browsers load media from this address too, so it must be reachable from them. */
    url: httpUrl('DAM_URL', 'http://recipe-mgmnt-dam-api.local-dev-server-2'),
    /** Name of the catalog that holds our uploads. Created when missing. */
    catalog: str('DAM_CATALOG', 'recipe-media'),
  },
  db: {
    type: dbType as 'mariadb' | 'mysql',
    host: str('DB_HOST', '127.0.0.1'),
    port: int('DB_PORT', 3306),
    database: str('DB_DATABASE', 'recipe_mgmnt'),
    username: str('DB_USERNAME', 'recipe_mgmnt'),
    password: str('DB_PASSWORD', ''),
    /** Apply pending migrations at startup. */
    migrationsRun: bool('DB_MIGRATIONS_RUN', true),
    /** Let TypeORM alter the schema to match the entities. Development only — never with real data. */
    synchronize: bool('DB_SYNCHRONIZE', false),
    logging: bool('DB_LOGGING', false),
  },
}

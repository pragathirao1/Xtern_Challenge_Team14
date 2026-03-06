import postgres from "postgres";

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error(
    "DATABASE_URL is not set. Add it to your environment (e.g. .env.local) pointing at your Supabase Postgres instance."
  );
}

export const sql = postgres(connectionString, {
  ssl: "require"
});


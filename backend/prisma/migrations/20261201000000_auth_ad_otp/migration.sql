-- Enterprise authentication: Active Directory identities, TOTP and MFA challenges.

CREATE TYPE "AuthSource" AS ENUM ('local', 'ad');

ALTER TABLE "users" ALTER COLUMN "password_hash" DROP NOT NULL;
ALTER TABLE "users"
  ADD COLUMN "auth_source" "AuthSource" NOT NULL DEFAULT 'local',
  ADD COLUMN "directory_id" VARCHAR(255),
  ADD COLUMN "directory_dn" VARCHAR(500),
  ADD COLUMN "otp_secret" TEXT,
  ADD COLUMN "otp_enabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "otp_enrolled_at" TIMESTAMP(3),
  ADD COLUMN "otp_last_used_step" INTEGER,
  ADD COLUMN "recovery_codes" JSONB;

CREATE UNIQUE INDEX "users_directory_id_key" ON "users"("directory_id");
CREATE INDEX "users_auth_source_idx" ON "users"("auth_source");

CREATE TABLE "auth_challenges" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "token_hash" VARCHAR(128) NOT NULL,
  "purpose" VARCHAR(30) NOT NULL,
  "expires_at" TIMESTAMP(3) NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "used_at" TIMESTAMP(3),
  "created_by_ip" VARCHAR(64),
  "user_agent" VARCHAR(500),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "auth_challenges_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "auth_challenges_token_hash_key" ON "auth_challenges"("token_hash");
CREATE INDEX "auth_challenges_user_id_idx" ON "auth_challenges"("user_id");
CREATE INDEX "auth_challenges_expires_at_idx" ON "auth_challenges"("expires_at");

ALTER TABLE "auth_challenges"
  ADD CONSTRAINT "auth_challenges_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "directory_config" (
  "id" VARCHAR(30) NOT NULL DEFAULT 'default',
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "url" VARCHAR(500) NOT NULL,
  "base_dn" VARCHAR(500) NOT NULL,
  "bind_dn" VARCHAR(500) NOT NULL,
  "encrypted_bind_password" TEXT,
  "user_filter" VARCHAR(1000) NOT NULL DEFAULT '(&(objectClass=user)(sAMAccountName={{login}}))',
  "start_tls" BOOLEAN NOT NULL DEFAULT false,
  "tls_reject_unauthorized" BOOLEAN NOT NULL DEFAULT true,
  "ca_certificate" TEXT,
  "jit_provision" BOOLEAN NOT NULL DEFAULT true,
  "default_role_id" UUID,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "directory_config_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "directory_config"
  ADD CONSTRAINT "directory_config_default_role_id_fkey"
  FOREIGN KEY ("default_role_id") REFERENCES "roles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "directory_group_role_mappings" (
  "id" UUID NOT NULL,
  "config_id" VARCHAR(30) NOT NULL DEFAULT 'default',
  "group_dn" VARCHAR(500) NOT NULL,
  "role_id" UUID NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "directory_group_role_mappings_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "directory_group_role_mappings_group_dn_key" ON "directory_group_role_mappings"("group_dn");
CREATE INDEX "directory_group_role_mappings_role_id_idx" ON "directory_group_role_mappings"("role_id");
CREATE INDEX "directory_group_role_mappings_config_id_idx" ON "directory_group_role_mappings"("config_id");

ALTER TABLE "directory_group_role_mappings"
  ADD CONSTRAINT "directory_group_role_mappings_role_id_fkey"
  FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "directory_group_role_mappings"
  ADD CONSTRAINT "directory_group_role_mappings_config_id_fkey"
  FOREIGN KEY ("config_id") REFERENCES "directory_config"("id") ON DELETE CASCADE ON UPDATE CASCADE;

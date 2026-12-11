exports.up = async knex => {
  await knex.schema.alterTable("users", table => {
    table.string("auth_name", 255).notNullable().defaultTo("");
    table.text("auth_image");
  });
  await knex("users").update({ auth_name: knex.ref("email") });

  const userReference = table => table.integer("userId").unsigned().notNullable()
    .references("users.id").onDelete("CASCADE").index();
  const timestamps = table => {
    table.dateTime("createdAt").notNullable().defaultTo(knex.fn.now());
    table.dateTime("updatedAt").notNullable().defaultTo(knex.fn.now());
  };

  await knex.schema.createTable("auth_sessions", table => {
    table.increments("id").primary();
    table.string("token", 255).notNullable().unique();
    table.dateTime("expiresAt").notNullable().index();
    table.text("ipAddress");
    table.text("userAgent");
    userReference(table);
    timestamps(table);
  });
  await knex.schema.createTable("auth_accounts", table => {
    table.increments("id").primary();
    table.string("accountId", 255).notNullable();
    table.string("providerId", 64).notNullable();
    table.text("accessToken");
    table.text("refreshToken");
    table.text("idToken");
    table.dateTime("accessTokenExpiresAt");
    table.dateTime("refreshTokenExpiresAt");
    table.text("scope");
    table.text("password");
    userReference(table);
    timestamps(table);
    table.unique(["providerId", "accountId"]);
  });
  await knex.schema.createTable("auth_verifications", table => {
    table.increments("id").primary();
    table.string("identifier", 255).notNullable().index();
    table.text("value").notNullable();
    table.dateTime("expiresAt").notNullable();
    timestamps(table);
  });
  await knex.schema.createTable("auth_passkeys", table => {
    table.increments("id").primary();
    table.text("name");
    table.text("publicKey").notNullable();
    table.string("credentialID", 512).notNullable().unique();
    table.bigInteger("counter").notNullable();
    table.string("deviceType", 32).notNullable();
    table.boolean("backedUp").notNullable();
    table.text("transports");
    table.dateTime("createdAt");
    table.string("aaguid", 100);
    userReference(table);
  });
};

exports.down = async knex => {
  for (const table of ["auth_passkeys", "auth_verifications", "auth_accounts", "auth_sessions"]) {
    await knex.schema.dropTable(table);
  }
  await knex.schema.alterTable("users", table => table.dropColumns("auth_name", "auth_image"));
};

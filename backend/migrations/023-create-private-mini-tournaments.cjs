"use strict";

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.createTable(
        "private_mini_tournaments",
        {
          id: {
            type: Sequelize.INTEGER,
            primaryKey: true,
            autoIncrement: true,
          },
          owner_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: "usuario", key: "idUsuario" },
            onDelete: "CASCADE",
          },
          name: { type: Sequelize.STRING(100), allowNull: false },
          participants: { type: Sequelize.JSONB, allowNull: false },
          slots: { type: Sequelize.JSONB, allowNull: false },
          results: {
            type: Sequelize.JSONB,
            allowNull: false,
            defaultValue: {},
          },
          status: {
            type: Sequelize.STRING(12),
            allowNull: false,
            defaultValue: "draft",
          },
          created_at: { type: Sequelize.DATE, allowNull: false },
          updated_at: { type: Sequelize.DATE, allowNull: false },
        },
        { transaction },
      );
      await queryInterface.addIndex("private_mini_tournaments", ["owner_id"], {
        name: "private_mini_tournaments_one_open_per_owner",
        unique: true,
        where: { status: ["draft", "active"] },
        transaction,
      });
      await queryInterface.addIndex(
        "private_mini_tournaments",
        ["owner_id", "created_at"],
        {
          transaction,
        },
      );
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable("private_mini_tournaments");
  },
};

import { DataTypes, Model } from "sequelize";

import database from "../config/database.js";

class PrivateMiniTournament extends Model {}

PrivateMiniTournament.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    ownerId: { type: DataTypes.INTEGER, allowNull: false },
    name: { type: DataTypes.STRING(100), allowNull: false },
    participants: { type: DataTypes.JSONB, allowNull: false },
    slots: { type: DataTypes.JSONB, allowNull: false },
    results: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
    status: {
      type: DataTypes.STRING(12),
      allowNull: false,
      defaultValue: "draft",
      validate: { isIn: [["draft", "active", "completed", "cancelled"]] },
    },
  },
  {
    sequelize: database,
    tableName: "private_mini_tournaments",
    underscored: true,
  },
);

export default PrivateMiniTournament;

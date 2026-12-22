const Sequelize = require('sequelize');
const db = require('../../database/database');

// RF-PEV-03 (AUT-055) — Ticket de un paso en una línea del cronograma (migración 20261222182023).
module.exports = db.sequelize.define(
  'cronograma_tickets',
  {
    id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
    linea_cronograma_id: { type: Sequelize.INTEGER, allowNull: false },
    actividad_paso_id: { type: Sequelize.INTEGER, allowNull: false },
    fecha: { type: Sequelize.DATEONLY, allowNull: false },
    repeticion: { type: Sequelize.TINYINT, allowNull: false, defaultValue: 1 },
    trabajador_id: { type: Sequelize.INTEGER, allowNull: false },
    estado: { type: Sequelize.STRING(10), allowNull: false, defaultValue: 'VIGENTE' },
    marcado_por: { type: Sequelize.INTEGER, allowNull: true },
    marcado_at: { type: Sequelize.DATE, allowNull: false }
  },
  {
    tableName: 'cronograma_tickets',
    freezeTableName: true,
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at'
  }
);

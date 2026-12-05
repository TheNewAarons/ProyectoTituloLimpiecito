const Sequelize = require('sequelize')
const db = require('../../database/database')

// RF-BOD-01 / D-204: centros de costo del usuario con rol Supervisor.
module.exports = db.sequelize.define(
    'usuario_centro_costo',
    {
        id:{ type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
        usuario_id:{ type: Sequelize.INTEGER, allowNull: false },
        centro_costo_id:{ type: Sequelize.INTEGER, allowNull: false }
    },
    { tableName: 'usuario_centros_costo', timestamps: false }
)

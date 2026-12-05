const Sequelize = require('sequelize')
const db = require('../../database/database');

// RF-BOD-10: artículo con tallas (migración 20261204140000). Cada talla es una fila de `productos`.
module.exports = db.sequelize.define(
    'producto_modelos',
    {
        id:{
            type: Sequelize.INTEGER,
            primaryKey: true,
            autoIncrement: true
        },
        nombre:{
            type: Sequelize.STRING,
            allowNull: false
        },
        descripcion:{
            type: Sequelize.STRING,
            allowNull: true
        },
        categoria:{
            type: Sequelize.STRING(10),
            allowNull: false,
            defaultValue: 'INSUMO'
        }
    },
    {
        tableName: 'producto_modelos',
        freezeTableName: true,
        timestamps: true,
        createdAt: 'created_at',
        updatedAt: 'updated_at'
    }
)

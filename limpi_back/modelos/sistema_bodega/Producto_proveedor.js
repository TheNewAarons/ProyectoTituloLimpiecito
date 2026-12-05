const Sequelize = require('sequelize')
const db = require('../../database/database');

// RF-BOD-08: proveedores de un producto (migración 20261204120000). Baja lógica con activo = 0.
// productos.proveedor_id sigue siendo el preferido.
module.exports = db.sequelize.define(
    'producto_proveedores',
    {
        id:{
            type: Sequelize.INTEGER,
            primaryKey: true,
            autoIncrement: true
        },
        producto_id:{
            type: Sequelize.INTEGER,
            allowNull: false
        },
        proveedor_id:{
            type: Sequelize.INTEGER,
            allowNull: false
        },
        codigo_proveedor:{
            type: Sequelize.STRING(60),
            allowNull: true
        },
        // CLP entero
        precio:{
            type: Sequelize.DECIMAL(14, 0),
            allowNull: true
        },
        activo:{
            type: Sequelize.TINYINT(1),
            allowNull: false,
            defaultValue: 1
        }
    },
    {
        tableName: 'producto_proveedores',
        freezeTableName: true,
        timestamps: true,
        createdAt: 'created_at',
        updatedAt: 'updated_at'
    }
)

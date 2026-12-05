const Sequelize = require('sequelize')
const db = require('../../database/database');

// RF-BOD-13: unidades dañadas o que no llegaron en una entrega (migración 20261205120000).
module.exports = db.sequelize.define(
    'entrega_incidencias',
    {
        id:{
            type: Sequelize.INTEGER,
            primaryKey: true,
            autoIncrement: true
        },
        solicitud_id:{ type: Sequelize.INTEGER, allowNull: false },
        solicitud_item_id:{ type: Sequelize.INTEGER, allowNull: false },
        producto_id:{ type: Sequelize.INTEGER, allowNull: false },
        // DANADO | NO_LLEGO
        tipo:{ type: Sequelize.STRING(10), allowNull: false },
        cantidad:{ type: Sequelize.INTEGER, allowNull: false },
        motivo:{ type: Sequelize.STRING(255), allowNull: false },
        estado:{ type: Sequelize.STRING(10), allowNull: false, defaultValue: 'PENDIENTE' },
        resolucion:{ type: Sequelize.STRING(20), allowNull: true },
        resolucion_motivo:{ type: Sequelize.STRING(255), allowNull: true },
        // CLP enteros: valor con que salió de bodega
        costo_unitario:{ type: Sequelize.DECIMAL(14, 0), allowNull: false },
        valor:{ type: Sequelize.DECIMAL(14, 0), allowNull: false },
        lista_insumo_id:{ type: Sequelize.INTEGER, allowNull: true },
        resuelta_por:{ type: Sequelize.INTEGER, allowNull: true },
        resuelta_at:{ type: Sequelize.DATE, allowNull: true }
    },
    {
        tableName: 'entrega_incidencias',
        freezeTableName: true,
        timestamps: true,
        createdAt: 'created_at',
        updatedAt: 'updated_at'
    }
)

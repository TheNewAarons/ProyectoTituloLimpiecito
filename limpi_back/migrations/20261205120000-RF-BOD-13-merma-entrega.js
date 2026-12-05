'use strict';

/**
 * RF-BOD-13 — Merma en entregas a supervisores.
 * solicitudes_bodega: datos del despacho y de la confirmación. NULL en las solicitudes existentes
 * (despachada_at IS NULL = flujo histórico, se muestran como siempre).
 * entrega_incidencias: unidades dañadas o que no llegaron, y cómo las resolvió administración.
 * Reversión: aborta si ya hay incidencias o solicitudes en tránsito.
 */

const SOLICITUDES = 'solicitudes_bodega';
const INCIDENCIAS = 'entrega_incidencias';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const columnas = {
      despachada_at: { type: Sequelize.DATE, allowNull: true },
      despachada_por: { type: Sequelize.INTEGER, allowNull: true },
      confirmada_por: { type: Sequelize.INTEGER, allowNull: true },
      confirmada_contexto: { type: Sequelize.STRING(30), allowNull: true }
    };
    const actuales = await queryInterface.describeTable(SOLICITUDES);
    for (const c of Object.keys(columnas)) {
      if (!actuales[c]) await queryInterface.addColumn(SOLICITUDES, c, columnas[c]);
    }

    const tablas = await queryInterface.showAllTables();
    if (tablas.indexOf(INCIDENCIAS) === -1) {
      const fk = (modelo) => ({
        type: Sequelize.INTEGER, allowNull: false,
        references: { model: modelo, key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT'
      });
      await queryInterface.createTable(INCIDENCIAS, {
        id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
        solicitud_id: fk(SOLICITUDES),
        solicitud_item_id: fk('solicitud_items'),
        producto_id: fk('productos'),
        tipo: { type: Sequelize.STRING(10), allowNull: false },
        cantidad: { type: Sequelize.INTEGER, allowNull: false },
        motivo: { type: Sequelize.STRING(255), allowNull: false },
        estado: { type: Sequelize.STRING(10), allowNull: false, defaultValue: 'PENDIENTE' },
        resolucion: { type: Sequelize.STRING(20), allowNull: true },
        resolucion_motivo: { type: Sequelize.STRING(255), allowNull: true },
        costo_unitario: { type: Sequelize.DECIMAL(14, 0), allowNull: false },
        valor: { type: Sequelize.DECIMAL(14, 0), allowNull: false },
        lista_insumo_id: { type: Sequelize.INTEGER, allowNull: true },
        resuelta_por: { type: Sequelize.INTEGER, allowNull: true },
        resuelta_at: { type: Sequelize.DATE, allowNull: true },
        created_at: { type: Sequelize.DATE, allowNull: false },
        updated_at: { type: Sequelize.DATE, allowNull: false }
      });
      for (const c of ['solicitud_id', 'producto_id', 'estado']) {
        await queryInterface.addIndex(INCIDENCIAS, [c], { name: 'idx_entrega_incidencias_' + c });
      }
    }
  },

  down: async (queryInterface) => {
    const contar = async (sql) => {
      const [filas] = await queryInterface.sequelize.query(sql);
      return Number(filas[0].n);
    };
    const tablas = await queryInterface.showAllTables();
    if (tablas.indexOf(INCIDENCIAS) !== -1 && await contar('SELECT COUNT(*) AS n FROM ' + INCIDENCIAS) > 0) {
      throw new Error('hay incidencias de entrega registradas: revertir esta migración las borraría');
    }
    if (await contar("SELECT COUNT(*) AS n FROM " + SOLICITUDES + " WHERE estado = 'EN_TRANSITO'") > 0) {
      throw new Error('hay solicitudes en tránsito: confirmar su recepción antes de revertir');
    }
    if (tablas.indexOf(INCIDENCIAS) !== -1) await queryInterface.dropTable(INCIDENCIAS);
    const actuales = await queryInterface.describeTable(SOLICITUDES);
    for (const c of ['confirmada_contexto', 'confirmada_por', 'despachada_por', 'despachada_at']) {
      if (actuales[c]) await queryInterface.removeColumn(SOLICITUDES, c);
    }
  }
};

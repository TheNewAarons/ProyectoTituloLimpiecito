'use strict';

/**
 * RNF-SEC-02 — Permiso "Publicable en la web" por categoría de documento.
 * Agrega categoria_documentos.publicable (false por defecto): toda categoría, existente o nueva, sigue sin poder
 * publicarse hasta que un administrador la habilite (con motivo y auditoría). Histórico intacto: la regla de
 * services/archivo/documentos-publicables.js también acepta las de CATEGORIAS_DOC_PUBLICABLES (por defecto
 * "Reglamento interno"), así que no hace falta tocar datos existentes.
 * Al revertir se quita la columna: las categorías vuelven a depender solo de la variable (más restrictivo, seguro).
 */
const TABLA = 'categoria_documentos';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const columnas = await queryInterface.describeTable(TABLA);
    if (!columnas.publicable) {
      await queryInterface.addColumn(TABLA, 'publicable', { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false });
    }
  },

  down: async (queryInterface) => {
    const columnas = await queryInterface.describeTable(TABLA);
    if (columnas.publicable) await queryInterface.removeColumn(TABLA, 'publicable');
  }
};

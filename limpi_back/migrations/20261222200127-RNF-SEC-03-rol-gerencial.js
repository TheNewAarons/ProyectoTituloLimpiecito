'use strict';

/**
 * RNF-SEC-03 (AUT-056) — Rol 'Gerencial' (el jefe): mismos permisos que Administrador, que se conserva.
 * Inserta la fila solo si no existe. Revertir solo quita la fila creada aquí (mismo nombre y descripción)
 * y únicamente si ningún usuario la tiene asignada.
 */
const ROL = { nombre: 'Gerencial', descripcion: 'Gerencia: todas las funciones (RNF-SEC-03)', estado: 1 };

const seleccionar = (qi, Sequelize, sql, replacements) =>
  qi.sequelize.query(sql, { replacements: replacements, type: Sequelize.QueryTypes.SELECT });

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const existe = await seleccionar(queryInterface, Sequelize, 'SELECT id FROM roles WHERE nombre = :nombre', { nombre: ROL.nombre });
    if (existe.length) return;
    await queryInterface.sequelize.query(
      'INSERT INTO roles (nombre, descripcion, estado) VALUES (:nombre, :descripcion, :estado)',
      { replacements: ROL }
    );
  },

  down: async (queryInterface, Sequelize) => {
    const filas = await seleccionar(queryInterface, Sequelize,
      'SELECT id FROM roles WHERE nombre = :nombre AND descripcion = :descripcion', { nombre: ROL.nombre, descripcion: ROL.descripcion });
    if (!filas.length) return;
    const ids = filas.map((f) => f.id);
    const usados = await seleccionar(queryInterface, Sequelize, 'SELECT COUNT(*) AS n FROM usuarios WHERE roleId IN (:ids)', { ids: ids });
    if (Number(usados[0].n) > 0) {
      throw new Error('[RNF-SEC-03] reversa abortada: hay usuarios con el rol Gerencial; no se borra.');
    }
    await queryInterface.sequelize.query('DELETE FROM roles WHERE id IN (:ids)', { replacements: { ids: ids } });
  }
};

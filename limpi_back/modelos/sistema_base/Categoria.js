const Sequelize = require('sequelize');
const db = require('../../database/database');

module.exports = db.sequelize.define(
  'categoria_documentos',
  {
    id: {
      type: Sequelize.INTEGER,
      primaryKey: true,
      autoIncrement: true
    },
    nombre: {
      type: Sequelize.STRING
    },
    descripcion: {
      type: Sequelize.STRING
    },
    tipo: {
      type: Sequelize.STRING
    },
    // RNF-SEC-02: permiso "Publicable en la web" (migración 20261207034643); false por defecto.
    publicable: {
      type: Sequelize.BOOLEAN,
      defaultValue: false
    },
    estado: {
      type: Sequelize.BOOLEAN
    }
  },
  {
    timestamps: false
  }
);

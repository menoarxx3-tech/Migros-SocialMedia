'use strict';
const multer = require('multer');
const paths = require('../config/paths');
const { maxUploadBytes } = require('../config');
const { token } = require('../utils');

const storage = multer.diskStorage({ destination: (req, file, cb) => cb(null, paths.resolve('uploads', 'imports')), filename: (req, file, cb) => cb(null, `tmp-${token(8)}`) });
const disk = multer({ storage, limits: { fileSize: maxUploadBytes, files: 1 } }).single('file');
const memory = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024, files: 1 } }).single('file');
/** Multer reads file names as latin1; decode so names such as "Shitjet Nëntor.xlsx" stay intact. */
const fixName = (req, res, next) => { if (req.file) req.file.originalname = Buffer.from(req.file.originalname, 'latin1').toString('utf8'); next(); };
module.exports = { file: [disk, fixName], image: [memory, fixName] };

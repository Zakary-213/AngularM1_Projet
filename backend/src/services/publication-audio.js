import mongoose from "mongoose";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

/*
 * Stockage des mix publiés dans MongoDB GridFS (#96), bucket « publications ».
 * Chaque membre de l'équipe lance son propre backend sur la même base Atlas :
 * un fichier sur le disque local serait invisible depuis les autres serveurs.
 * GridFS découpe le WAV en morceaux de 255 Ko dans la base partagée.
 * Les fonctions sont regroupées dans un objet pour être remplacées en test.
 */

export const PUBLICATION_BUCKET = "publications";

function bucket() {
  return new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: PUBLICATION_BUCKET });
}

export const publicationAudio = {
  /** Enregistre les octets reçus et renvoie l'identifiant GridFS. */
  async save(buffer, { filename, contentType }) {
    const upload = bucket().openUploadStream(filename, { metadata: { contentType } });
    await pipeline(Readable.from([buffer]), upload);
    return upload.id;
  },

  /** Métadonnées du fichier (taille en octets), ou null s'il n'existe pas. */
  async find(fileId) {
    const [file] = await bucket().find({ _id: fileId }).limit(1).toArray();
    return file ? { length: file.length } : null;
  },

  /** Flux de lecture ; `end` est exclusif, comme pour GridFSBucket. */
  openStream(fileId, { start, end }) {
    return bucket().openDownloadStream(fileId, { start, end });
  },

  async remove(fileId) {
    await bucket().delete(fileId);
  },
};

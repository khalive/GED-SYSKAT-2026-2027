export interface PageResultat<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

export type TypeChamp = 'texte' | 'nombre' | 'date' | 'booleen';

export interface ChampMetadonnee {
  id: number;
  nom: string;
  type_champ: TypeChamp;
  obligatoire: boolean;
}

export interface TypeDocument {
  id: number;
  code: string;
  libelle: string;
  libelle_ar: string;
  confidentiel: boolean;
  roles_autorises: number[];
  champs: ChampMetadonnee[];
}

export interface TypeDocumentListe {
  id: number;
  code: string;
  libelle: string;
  libelle_ar: string;
  confidentiel: boolean;
}

export interface TypeDocumentWrite {
  code: string;
  libelle: string;
  libelle_ar: string;
  confidentiel: boolean;
  roles_autorises?: number[];
}

export interface ChampMetadonneeWrite {
  nom: string;
  type_champ: TypeChamp;
  obligatoire: boolean;
}

export interface Dossier {
  id: number;
  cote: string;
  intitule: string;
  type_dossier: 'etudiant' | 'personnel' | 'administratif' | 'financier';
  matricule: string;
  parent: number | null;
  annee_debut: number | null;
  annee_fin: number | null;
  classification: 'public' | 'interne' | 'confidentiel';
  roles_autorises: number[];
  nb_documents: number;
}

export interface DossierWrite {
  cote: string;
  intitule: string;
  type_dossier: Dossier['type_dossier'];
  matricule: string;
  parent: number | null;
  annee_debut: number | null;
  annee_fin: number | null;
  classification: Dossier['classification'];
  roles_autorises?: number[];
}

export interface DocumentListe {
  id: number;
  reference: string;
  titre: string;
  titre_ar: string;
  type_document: number;
  type_document_libelle: string;
  lot: number | null;
  dossier: number | null;
  dossier_cote: string | null;
  emplacement: number | null;
  langue: 'fr' | 'ar' | 'fr-ar';
  annee_document: number | null;
  statut: StatutDocument;
  classification: Dossier['classification'];
  date_creation: string;
}

export type StatutDocument =
  | 'brouillon'
  | 'en_indexation'
  | 'en_controle'
  | 'valide'
  | 'rejete'
  | 'archive'
  | 'a_eliminer'
  | 'elimine';

export interface VersionDocument {
  id: number;
  document: number;
  numero_version: number;
  format: string;
  pdf_a: boolean;
  empreinte_sha256: string;
  courante: boolean;
  date_creation: string;
}

export interface DocumentDetail {
  id: number;
  reference: string;
  titre: string;
  titre_ar: string;
  type_document: number;
  dossier: number | null;
  lot: number | null;
  emplacement: number | null;
  langue: 'fr' | 'ar' | 'fr-ar';
  annee_document: number | null;
  statut: StatutDocument;
  classification: Dossier['classification'];
  metadonnees: Record<string, string | number | boolean | null>;
  empreinte_sha256: string;
  cree_par: number | null;
  date_creation: string;
  version_courante: VersionDocument | null;
  nb_pages: number;
}

export interface DocumentWrite {
  reference: string;
  titre: string;
  titre_ar: string;
  type_document: number;
  dossier: number | null;
  langue: DocumentDetail['langue'];
  annee_document: number | null;
  classification: Dossier['classification'];
  metadonnees: Record<string, string | number | boolean | null>;
}

export interface PageDocument {
  id: number;
  version: number;
  numero: number;
  texte_ocr: string;
  confiance_ocr: number | null;
  rotation: number;
}

export interface LotNumerisation {
  id: number;
  numero_lot: string;
  operateur: number;
  operateur_nom: string;
  date_debut: string;
  nb_documents_prevus: number;
  nb_documents_importes: number;
  progression: number;
  score_ocr_moyen?: number | null;
  tous_archives?: boolean;
  statut: 'cree' | 'en_cours' | 'en_controle' | 'valide' | 'a_reprendre' | 'rejete';
}

export interface LotNumerisationWrite {
  numero_lot: string;
  date_debut: string;
  nb_documents_prevus: number;
}

export interface AffectationArchivage {
  document: number;
  dossier: number;
  emplacement: number;
}

export interface ControleQualite {
  id: number;
  lot: number;
  controleur: number;
  controleur_nom: string;
  date_controle: string;
  taux_conformite: number;
  taille_echantillon: number;
  documents_conformes: number;
  decision: 'conforme' | 'a_reprendre' | 'rejete';
  commentaire: string;
}

export interface ControleQualiteWrite {
  taille_echantillon: number;
  documents_conformes: number;
  decision: ControleQualite['decision'];
  commentaire: string;
}

export interface TacheOCR {
  id: number;
  document: number;
  document_reference: string;
  document_titre?: string;
  lot?: number | null;
  langue: 'fra' | 'ara' | 'ara+fra';
  statut: 'en_attente' | 'en_cours' | 'terminee' | 'echec';
  confiance: number | null;
  progression: number;
  pages_total: number;
  pages_traitees: number;
  texte_extrait: string;
  debut: string | null;
  fin: string | null;
  erreur: string;
}

export interface TacheOCRWrite {
  document: number;
  langue: TacheOCR['langue'];
}

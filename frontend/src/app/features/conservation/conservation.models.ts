import { PageApi } from '../../core/models/accounts-admin.models';

export interface RegleConservation {
  id: number;
  type_document: number;
  libelle: string;
  duree_annees: number | null;
  sort_final: 'conserver' | 'eliminer' | 'verser';
}

export interface EmplacementPhysique {
  id: number;
  salle: string;
  rayon: string;
  boite: string;
  etat: 'bon' | 'moyen' | 'degrade' | 'critique';
  nombre_documents: number;
}

export interface LigneBordereau {
  id: number;
  bordereau: number;
  document: number;
  document_reference: string;
  observation: string;
}

export interface BordereauElimination {
  id: number;
  numero: string;
  date_creation: string;
  statut: 'brouillon' | 'valide' | 'rejete' | 'execute';
  motif_rejet: string;
  etabli_par: number;
  etabli_par_nom: string;
  lignes: LigneBordereau[];
}

export type PageResultat<T> = PageApi<T>;

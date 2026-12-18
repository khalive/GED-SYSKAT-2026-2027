import { PageApi } from '../../core/models/accounts-admin.models';

export type StatutDemande =
  | 'brouillon'
  | 'soumise'
  | 'en_verification'
  | 'paiement_en_attente'
  | 'en_validation'
  | 'complement_requis'
  | 'acceptee'
  | 'rejetee'
  | 'livree'
  | 'annulee';

export interface Paiement {
  id: number;
  demande: number;
  demande_numero: string;
  montant: string;
  mode: 'especes' | 'virement' | 'mobile_money' | 'bankily';
  statut: 'en_attente' | 'valide' | 'refuse' | 'annule' | 'expire';
  numero_recu: string;
  reference_externe?: string | null;
  telephone_payeur?: string;
  mode_simulation?: boolean;
  motif_refus?: string;
}

export interface PieceJustificative {
  id: number;
  demande: number;
  type_piece: string;
  fichier: string;
  verifiee: boolean;
}

export interface EtapeWorkflow {
  id: number;
  demande: number;
  ordre: number;
  role_requis: string;
  statut: 'en_attente' | 'approuvee' | 'rejetee';
  assignee_a: number | null;
  assignee_username: string | null;
  date_action: string | null;
  commentaire: string;
}

export interface DemandeDuplicata {
  id: number;
  numero_demande: string;
  demandeur: number;
  demandeur_username: string;
  demandeur_matricule: string;
  type_demande: string;
  statut: StatutDemande;
  motif: string;
  date_depot: string | null;
  tarif_mru: string;
  document_original: number | null;
  document_original_reference: string | null;
  verification_archive?:
    | 'trouvee'
    | 'introuvable'
    | 'archive_non_validee'
    | 'ambigue'
    | 'erreur'
    | '';
  date_verification_archive?: string | null;
  pieces: PieceJustificative[];
  etapes: EtapeWorkflow[];
  paiement: Paiement | null;
  document_genere: {
    id: number;
    numero_officiel: string;
    code_qr: string;
    fichier: string;
    signe: boolean;
  } | null;
}

export type PageResultat<T> = PageApi<T>;

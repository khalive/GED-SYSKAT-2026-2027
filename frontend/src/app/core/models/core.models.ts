import { PageApi } from './accounts-admin.models';

export type StatutSuiviNotification = 'envoye' | 'recu' | 'lu';

export interface NotificationServeur {
  id: number;
  groupe_id?: string | null;
  type_evenement?: 'message' | 'accuse_lecture';
  notification_origine?: number | null;
  canal: 'email' | 'sms' | 'interne';
  sujet: string;
  message: string;
  destinataire?: number;
  destinataire_username?: string;
  expediteur?: number | null;
  expediteur_username?: string | null;
  lue: boolean;
  statut?: StatutSuiviNotification;
  date_envoi: string | null;
  date_reception?: string | null;
  date_lecture?: string | null;
}

export interface PreferenceNotification {
  son_actif: boolean;
}

export interface Sauvegarde {
  id: number;
  type: 'complete' | 'base_donnees' | 'fichiers';
  date: string;
  emplacement: string;
  statut: 'en_cours' | 'terminee' | 'echec';
  verifiee: boolean;
  lancee_par: number | null;
  lancee_par_username: string | null;
  taille_octets?: number | null;
  telechargeable?: boolean;
}

export interface SupervisionSysteme {
  bdd: {
    operationnelle: boolean;
    moteur: string;
    nom: string;
  };
  stockage: {
    media_octets: number;
    media_fichiers: number;
    sauvegardes_octets: number;
    sauvegardes_fichiers: number;
  };
  compteurs: {
    utilisateurs_total: number;
    utilisateurs_actifs: number;
    documents_total: number;
    lots_total: number;
    taches_ocr_echec: number;
    evenements_audit: number;
    sauvegardes_terminees: number;
  };
  derniere_sauvegarde: Sauvegarde | null;
  environnement: {
    python: string;
    django: string;
    systeme: string;
    mode_maintenance: boolean;
  };
}

export interface ConfigurationSysteme {
  nom_plateforme: string;
  taille_max_fichier_mo: number;
  retention_sauvegardes_jours: number;
  sauvegarde_auto_active: boolean;
  frequence_sauvegarde: 'quotidienne' | 'hebdomadaire' | 'mensuelle';
  mode_maintenance: boolean;
  date_modification?: string;
  modifie_par_username?: string | null;
}

export type NotificationPage = PageApi<NotificationServeur>;
export type SauvegardePage = PageApi<Sauvegarde>;

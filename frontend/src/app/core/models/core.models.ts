import { PageApi } from './accounts-admin.models';

export interface NotificationServeur {
  id: number;
  canal: 'email' | 'sms' | 'interne';
  sujet: string;
  message: string;
  lue: boolean;
  date_envoi: string | null;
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
}

export type NotificationPage = PageApi<NotificationServeur>;
export type SauvegardePage = PageApi<Sauvegarde>;

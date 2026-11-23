import django_filters

from .models import Document, Dossier, TypeDocument


class TypeDocumentFilter(django_filters.FilterSet):
    class Meta:
        model = TypeDocument
        fields = {"code": ["exact"], "confidentiel": ["exact"]}


class DossierFilter(django_filters.FilterSet):
    annee_debut = django_filters.NumberFilter(field_name="annee_debut")

    class Meta:
        model = Dossier
        fields = ["type_dossier", "matricule", "parent", "classification"]


class DocumentFilter(django_filters.FilterSet):
    annee_min = django_filters.NumberFilter(
        field_name="annee_document", lookup_expr="gte"
    )
    annee_max = django_filters.NumberFilter(
        field_name="annee_document", lookup_expr="lte"
    )

    class Meta:
        model = Document
        fields = [
            "type_document",
            "dossier",
            "statut",
            "langue",
            "annee_document",
            "classification",
            "lot",
            "cree_par",
        ]

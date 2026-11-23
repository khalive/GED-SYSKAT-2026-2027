from drf_spectacular.extensions import OpenApiViewExtension
from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework import serializers


class VerificationAuthenticiteSchema(OpenApiViewExtension):
    target_class = "apps.accounts.views.VerificationAuthenticiteView"

    def view_replacement(self):
        class FixedView(self.target_class):
            @extend_schema(
                responses=inline_serializer(
                    name="VerificationAuthenticite",
                    fields={
                        "authentique": serializers.BooleanField(),
                        "numero_officiel": serializers.CharField(),
                        "date_generation": serializers.DateTimeField(),
                        "signe": serializers.BooleanField(),
                    },
                )
            )
            def get(self, request, code_qr):
                return super().get(request, code_qr)

        return FixedView

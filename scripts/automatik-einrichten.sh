#!/usr/bin/env bash
# Einmalig in der Google Cloud Shell ausführen: erlaubt GitHub (nur dieses Repo, nur main),
# die App über Firebase Hosting zu veröffentlichen. Es wird kein Schlüssel erzeugt.
set -euo pipefail
PROJEKT=gen-lang-client-0029892754
NUMMER=121805676313
REPO=MaKu1804/Narrenkreis-App-
NAME=github-veroeffentlichen
SA=$NAME@$PROJEKT.iam.gserviceaccount.com

gcloud services enable iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com --project $PROJEKT

gcloud iam service-accounts describe $SA --project $PROJEKT >/dev/null 2>&1 ||
  gcloud iam service-accounts create $NAME --project $PROJEKT --display-name "GitHub Veröffentlichung"
sleep 10

for ROLLE in roles/firebasehosting.admin roles/serviceusage.apiKeysViewer; do
  gcloud projects add-iam-policy-binding $PROJEKT --member "serviceAccount:$SA" --role $ROLLE --condition=None >/dev/null
done

gcloud iam workload-identity-pools describe github --location global --project $PROJEKT >/dev/null 2>&1 ||
  gcloud iam workload-identity-pools create github --location global --project $PROJEKT

gcloud iam workload-identity-pools providers describe narrenkreis --workload-identity-pool github --location global --project $PROJEKT >/dev/null 2>&1 ||
  gcloud iam workload-identity-pools providers create-oidc narrenkreis --workload-identity-pool github --location global --project $PROJEKT \
    --issuer-uri https://token.actions.githubusercontent.com \
    --attribute-mapping "google.subject=assertion.sub,attribute.repository=assertion.repository" \
    --attribute-condition "assertion.repository=='$REPO' && assertion.ref=='refs/heads/main'"

gcloud iam service-accounts add-iam-policy-binding $SA --project $PROJEKT --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/projects/$NUMMER/locations/global/workloadIdentityPools/github/attribute.repository/$REPO" >/dev/null

echo "FERTIG - Automatik ist eingerichtet."

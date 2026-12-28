# Deployment

The site is deployed as one container image that serves `build/client` with nginx on port 8080. `deploy/Containerfile` runs `pnpm build` inside the image build, so an image cannot be built from a run file that is not recorded.

## Container image

| Step                     | Command                                                                                                                                                                        |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Build                    | `podman build -f deploy/Containerfile -t context-lens-app .`                                                                                                                   |
| Run as OpenShift runs it | `podman run --rm --publish 127.0.0.1:8080:8080 --user 54321:0 --read-only --cap-drop ALL --security-opt no-new-privileges --tmpfs /tmp:rw,size=32m,mode=1777 context-lens-app` |
| Test                     | `CONTEXT_LENS_BASE_URL=http://127.0.0.1:8080 pnpm exec playwright test -c playwright.recorded.config.ts`                                                                       |

The build stage is Node 26 on Debian 12 and installs Chromium, which draws the share images. The serve stage is `nginxinc/nginx-unprivileged` 1.30. Both are pinned by digest in the `Containerfile`. Dependabot proposes newer ones once a month in one pull request (`.github/dependabot.yml`), and CI builds and tests the image from it. A merged update reaches the site with the next release. The image is about 180 MB.

`CONTEXT_LENS_ORIGIN` is a build argument. Its default is `https://context-lens-app.contextwindowarchitecture.io`. The share-image addresses in page metadata are absolute, so an image built for one origin shows the wrong share images on another.

The container needs no particular user id. nginx writes its pid file and temporary files under `/tmp`, which must be writable; every other path can be read-only. The user id in the command above is arbitrary. OpenShift assigns one above 1000000000, which rootless podman cannot map.

## What nginx serves

| Request                                                       | Response                                                                              |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| A prerendered page                                            | The file, with `Cache-Control: no-cache`                                              |
| `/assets/*`                                                   | The file, with `Cache-Control: public, max-age=31536000, immutable`; 404 when missing |
| `/runs/*`, `/og/*`                                            | The file, with `Cache-Control: public, max-age=300`; 404 when missing                 |
| A path ending in `.data`                                      | The file, with `Cache-Control: no-cache`; 404 when missing                            |
| Any other path that is not a file, such as `/run/:scenarioId` | `__spa-fallback.html` with status 200 and `Cache-Control: no-cache`                   |
| `/healthz`                                                    | Status 200 and the text `ok`                                                          |

Every response carries `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin` and `Strict-Transport-Security: max-age=31536000`. The policy is the worker's for `assets/verify-worker-<hash>.js` and the document's for every other path. Text responses of 1024 bytes or more are compressed with gzip. `tests/recorded/server.spec.ts` checks each row.

## OpenShift

`deploy/base/` is a kustomization for the namespace `cwa-lens`. It does not create the namespace.

| File                        | Contents                                                                                                                                                                                                                                           |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `deployment.yaml`           | Two replicas, replaced one at a time. Pulls the image at every pod start, with the secret `context-lens-app-pull`. No service account token, non-root, read-only root file system, no capabilities, an `emptyDir` at `/tmp`, probes on `/healthz`. |
| `service.yaml`              | Port 8080                                                                                                                                                                                                                                          |
| `certificate.yaml`          | A cert-manager `Certificate` for the host, issued by the `Issuer` named `letsencrypt` and stored in the Secret `context-lens-app-tls`                                                                                                              |
| `router-secret-access.yaml` | A Role and RoleBinding that let the router's service account get, list and watch that one Secret                                                                                                                                                   |
| `route.yaml`                | Host `context-lens-app.contextwindowarchitecture.io`, TLS ended at the router, plain HTTP redirected to HTTPS. The certificate is read from the Secret `context-lens-app-tls`. The router's session cookie is turned off.                          |
| `poddisruptionbudget.yaml`  | One replica stays available while a node is drained                                                                                                                                                                                                |
| `kustomization.yaml`        | The namespace, a shared label, and the image by release tag                                                                                                                                                                                        |

The kustomization names the image `quay.io/contextwindowarchitecture/context-lens-app` by release tag, for example `v1.0.0`. The repository is private, so the Deployment names the pull secret `context-lens-app-pull`. The container's `imagePullPolicy` is `Always`: each pod start asks the registry for the tag's image.

### Releases

`.github/workflows/release.yml` runs when a tag of the form `v1.2.3` is pushed. It stops at the first step that fails, and nothing is pushed before the tests pass.

| Step           | What it does                                                                                                                                                                                                                                                                                   |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Check the tag  | Fails unless the tag has the form `v1.2.3`, the tagged commit is on `main`, and `deploy/base` at that commit names the image with the same tag                                                                                                                                                 |
| Registry       | Logs in to Quay with the repository secrets and fails when the tag is in the registry already. A release tag is pushed once.                                                                                                                                                                   |
| Write check    | Starts an upload to the image repository and cancels it (`scripts/check-registry-write.mjs`). An account that can only read fails here, before the build.                                                                                                                                      |
| Commits        | Writes the release's commit list before anything is built or pushed, so a failure there leaves no image behind                                                                                                                                                                                 |
| Build and test | Builds the image from the tagged commit, starts it as OpenShift runs it, and runs the recorded suite against the container                                                                                                                                                                     |
| Push           | Pushes the image as `:<tag>`, copies it to `:latest` inside the registry, and checks that both have the same digest                                                                                                                                                                            |
| GitHub Release | Creates the release for the tag. Its notes give the image's digest, then every commit since the previous version tag (the whole history for a first release; `scripts/release-notes.mjs` writes the list, at most 200 commits), then GitHub's generated notes, which list merged pull requests |

The workflow needs two repository secrets for an account that can write to the image repository, such as a Quay robot account with write permission on this one repository. Each command asks for the value:

```bash
gh secret set QUAY_USERNAME
```

```bash
gh secret set QUAY_PASSWORD
```

To release a version, run one command on `main` with nothing uncommitted:

```bash
pnpm release v1.2.3
```

| Step   | What `scripts/release.mjs` does                                                                                                                                                                                              |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Check  | Stops unless the version has the form `v1.2.3` and is not lower than the one the kustomization names, no tracked file is changed, the tag exists neither here nor on `origin`, and `main` contains `origin/main`             |
| Commit | Sets `newTag` in `deploy/base/kustomization.yaml` and commits that one file as "Release v1.2.3" with a sign-off. When the kustomization names the version already, it makes no commit and the tag goes on the newest commit. |
| Tag    | Creates a signed tag on that commit                                                                                                                                                                                          |
| Push   | Pushes `main` and the tag in one atomic push: both arrive or neither does. Commits on `main` that were not pushed yet go with it.                                                                                            |

`pnpm release v1.2.3 --dry-run` runs the checks and prints these steps without changing anything. The commit and the tag are signed with your own key, so the key must be unlocked. A step that fails prints what exists and how to continue or undo.

When the workflow has finished, deploy the release:

```bash
oc apply -k deploy/base
```

```bash
oc -n cwa-lens rollout status deployment/context-lens-app
```

An apply made before the workflow has pushed the image starts a pod that reports `ImagePullBackOff`. The running pods keep serving, because the Deployment replaces a pod only once its replacement is ready, and the new pod starts once the image exists.

`latest` always names the newest release. The manifests do not use it.

The cluster must provide three things before the first apply. None of them is in `deploy/base/`.

| Requirement                                      | Detail                                                                                                                      |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| The namespace `cwa-lens`                         | `oc new-project cwa-lens`                                                                                                   |
| The pull secret `context-lens-app-pull`          | A `kubernetes.io/dockerconfigjson` Secret in the namespace, for an account that can read the image repository               |
| cert-manager and an `Issuer` named `letsencrypt` | The `Issuer` must be in `cwa-lens`. An `Issuer` is namespaced, so one of the same name in another namespace does not count. |

The pull secret can be created from a Docker configuration file:

```bash
oc -n cwa-lens create secret generic context-lens-app-pull --type=kubernetes.io/dockerconfigjson --from-file=.dockerconfigjson=quay-auth.json
```

Quay offers that file for download on a robot account's page. A robot account with read access to this one repository limits what a leaked secret gives away. The file and the secret are not in this repository.

The first apply needs two runs. OpenShift rejects a Route that names a Secret which does not exist yet, and cert-manager writes the Secret only after the first run has created the `Certificate`:

```bash
oc apply -k deploy/base
```

That run creates every object except the Route and exits with status 1. Its last line reads `Not found: "secrets \"context-lens-app-tls\" not found"`.

```bash
oc -n cwa-lens wait --for=condition=Ready certificate/context-lens-app-tls --timeout=10m
```

```bash
oc apply -k deploy/base
```

```bash
oc -n cwa-lens rollout status deployment/context-lens-app
```

A later release follows the steps under Releases.

| Symptom                                                                                          | Cause                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A pod reports `ImagePullBackOff`                                                                 | The pull secret is missing or cannot read the repository, or the release workflow has not pushed the tag the kustomization names                                                                                                                                                                                                                       |
| Every `oc apply` prints `poddisruptionbudget.policy/context-lens-app configured`                 | `kubectl`'s client-side apply sends a budget's `selector` in every patch, because the field's patch strategy is `replace` and such a field is not compared first. The patch is not empty, so the message is "configured". The object on the cluster does not change. No action is needed: `oc diff -k deploy/base` shows no difference for the budget. |
| `oc apply` prints `deployment.apps/context-lens-app unchanged` and the site serves the old files | The manifests name a tag the cluster already runs, so no pod started, and a pod pulls its image only when it starts. Start new pods with `oc -n cwa-lens rollout restart deployment/context-lens-app`.                                                                                                                                                 |
| A change to `route.yaml` is applied and the site behaves as before                               | The router kept its old configuration for the Route. Run `oc -n cwa-lens delete route context-lens-app`, then apply again. The site answers 503 between the two commands.                                                                                                                                                                              |
| The Route is rejected with `router serviceaccount does not have permission`                      | `router-secret-access.yaml` was not applied, or the Route names a different Secret than the Role does                                                                                                                                                                                                                                                  |
| The `Certificate` does not become ready                                                          | The `Issuer` is missing from the namespace, or its challenge cannot be answered: `oc -n cwa-lens describe certificate context-lens-app-tls`                                                                                                                                                                                                            |

OpenShift nodes are `amd64` on most clusters. An image built on an Arm machine needs `--platform linux/amd64` in the build command. The build stage still runs on the build machine's own architecture, because Chromium does not run under emulation; only the nginx stage is taken for the platform named.

### Certificate

`certificate.yaml` asks cert-manager for a certificate for `context-lens-app.contextwindowarchitecture.io` with an ECDSA P-256 key that is replaced at each renewal. cert-manager stores the certificate and key in the Secret `context-lens-app-tls` and renews them there. The Route names that Secret in `spec.tls.externalCertificate`, and the router reads it. The private key is in the Secret only.

For an ACME issuer that uses the HTTP-01 challenge, public DNS for the host must point at the cluster's router before the `Certificate` is created.

```bash
oc -n cwa-lens get certificate context-lens-app-tls
```

That command shows `True` under `READY` once the certificate is issued.

Checks after a deployment:

```bash
curl -sS -o /dev/null -w '%{http_code} %{redirect_url}\n' http://context-lens-app.contextwindowarchitecture.io/
```

```bash
CONTEXT_LENS_BASE_URL=https://context-lens-app.contextwindowarchitecture.io pnpm exec playwright test -c playwright.recorded.config.ts
```

The first prints `302` or `301` and the HTTPS address. The second fails on an invalid certificate, on a response header that differs from the table above, on a cookie set by the router, and on a request to another origin.

# Portfolio website

This portfolio uses Hugo. Run `hugo server` for local preview and `hugo --gc --minify` for the production build. Vercel publishes Hugo's `public/` output using `vercel.json`.

## Google Drive certificates

The About page reads `data/credentials.json` and displays WebP images from `static/certificates/`. The sync uses the service account with read-only Drive access and lists only descendants of the configured folder. Keep the folder private and grant the service account Viewer access. The script skips Drive shortcuts and reads only PDF, PNG, JPEG, and WebP sources. PDF previews use the first page.

### Configure and review

1. Use Python 3.12 or later and install the dependencies with `python -m pip install -r scripts/requirements-certificates.txt`.
2. Set `GOOGLE_SERVICE_ACCOUNT_JSON` to the service account key JSON and `GOOGLE_DRIVE_FOLDER_ID` to the root folder ID in your local terminal environment. Reuse the corresponding GitHub repository secrets for automation. If you need to read the JSON from a file locally, store it under `.certificates-private/`, which Git ignores.
3. Run `python scripts/sync-certificates.py inventory`. This verifies live authentication and folder listing and writes `.certificates-private/inventory.json`. The inventory contains file IDs, suggested titles and issuers, and approval tokens. It stays local and the command downloads no certificate content.
4. Open the original in your private Drive and review the visible content, including personal information and QR codes. Review the suggested title, issuer and source folder in the inventory. Add an entry keyed by the matching file ID to `.certificates-private/overrides.json` and copy its current approval token. For example:

   ```json
   {
     "EXAMPLE_DRIVE_FILE_ID": {
       "approved": true,
       "approval_token": "COPY_THE_APPROVAL_TOKEN_FROM_THE_PRIVATE_INVENTORY",
       "title": "Reviewed certificate title",
       "issuer": "Google",
       "category": "Cloud courses",
       "kind": "certification",
       "issued": null,
       "credential_id": null,
       "url": null,
       "featured": true
     }
   }
   ```

   Only `approved` and `approval_token` are required to publish. Use `certification`, `license` or `null` for `kind`, and `YYYY-MM-DD` or `null` for `issued`. Use a public HTTPS issuer verification link for `url`. Provide only information you have checked. The All featured filter shows approved items marked `featured: true`. The type filters show approved items of their respective types, and **more >>>** opens the full approved collection. A credential with an unknown type can still appear in the featured or full collection.
5. Store the full contents of the overrides file in the GitHub Actions repository secret `CERTIFICATE_OVERRIDES_JSON`. Use `{}` for an intentionally empty approval list. Update this secret when you revise approvals or metadata. The script reads this environment variable first and falls back to the ignored file for local runs. Keep a private copy because GitHub does not let you read back a secret value.

Approval applies to the reviewed file contents, filename and folder path. A replacement, rename or move requires a fresh review and token. On a complete successful run, deleted files and approvals that are removed, revoked or stale disappear from the live collection. Removing a published certificate does not remove it from Git history or earlier deployments.

### Run the sync

- Locally, run `python scripts/sync-certificates.py sync`, then `python scripts/sync-certificates.py validate`. Review the changes under `data/credentials.json` and `static/certificates/` before committing them. Make overrides in the private file because the manifest is generated.
- On GitHub, open **Actions → Sync certificates → Run workflow** and select the default branch. The workflow runs daily at 02:23 UTC, validates the results, and pushes only changes to the manifest and WebP assets. If another commit lands while the job runs, Git rejects the non-fast-forward push. Rerun on the new branch tip.
- Vercel builds the synchronized assets when it deploys the connected branch. Check that the GitHub default branch is the configured Vercel production branch and permits the workflow's push. If Vercel rejects the bot author or requires a verified commit, configure your project's deployment policy or deploy that commit through your existing authorized Vercel process. See [Vercel Git deployment requirements](https://vercel.com/docs/git).

### Troubleshoot

- **Authentication or discovery failed.** Check both Drive secrets, that Drive API v3 is enabled, that the key is active, and that the service account can open the configured root and descendants. Run `inventory` locally to verify access. Diagnostics omit third-party error details that could contain private data.
- **No certificate appeared.** Refresh the private inventory, confirm the file is a supported binary file under the configured root, and compare the approval token and `approved: true` with your overrides. Check `featured` if you expect to see it on the initial slide.
- **Processing or validation failed.** Check override field names and values, and open the approved sources to check for corrupt or encrypted files. The script stages the complete snapshot and validates it before replacing local outputs. The workflow pushes only after both sync and validation succeed.
- **Tests.** Run `python -m unittest discover -s scripts -p test_sync_certificates.py` for certificate sync tests, `node --test scripts/*.test.cjs` for site JavaScript tests, and `hugo --gc --minify` for the production build.

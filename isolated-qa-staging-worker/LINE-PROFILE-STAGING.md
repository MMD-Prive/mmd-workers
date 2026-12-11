# Premium grace staging preview

The isolated gateway verifies the existing QA session expiry and its linked LINE digest against the server allowlist before calling the named QaLineProfile RPC on member-pages-worker-staging. The RPC uses the canonical member resolver and the Premium grace display policy introduced in #3509 and included in 5db77b7c. It returns only the display summary. It issues no membership or service grant. Home retains its own QA client and Active/Home checks.

The preview requires compatible versions of both Workers. Publish the Member Pages entrypoint to staging first and verify the named binding before activating QA_PROFILE_PREVIEW. In this QA preview an unmatched grace case stays checking. Neither Worker needs a production session cookie. The HTTP profile entrypoint and RPC are separate entrypoints using the same display policy.

Local acceptance exercises a linked session, restricted grace display, Home HTML and invalid session evidence. Rendered LINE screens still require a separately approved staging release.

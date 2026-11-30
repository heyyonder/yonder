# site

The facts that yonder.so shows, kept here so that the site, the README and the app say the same thing.

- `faq.md`: the questions and answers. The home page of yonder.so builds its FAQ from it, the question box of the site
  answers from it, and the `about_yonder` tool of the bridge gives it to the voice agent.
- `llms.txt`: the summary of Yonder for search engines and LLMs. The site serves it at https://yonder.so/llms.txt, and
  the question box answers from it.

A change here reaches yonder.so at the next deploy of the site, which reads this folder on the `dev` branch. It does not
start a release of the apps.

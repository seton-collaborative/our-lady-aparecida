// Decap CMS setup for the Our Lady of Aparecida site (proof of the sign-in path).
//
// The settings are written here instead of in config.yml so the sign-in and GitHub
// addresses follow whichever address the page is opened on (the live site or a
// Netlify preview). Everything goes through this site's own /api functions:
//   /api/auth and /api/callback  sign in with the diocesan Microsoft account
//   /api/github                  checks the person's level, then saves to GitHub
//
// Only two Editor-level collections are set up for the proof. The rest of the
// content (Mass schedule, ministries, page text) is added after the proof works.

(function () {
  var origin = window.location.origin;

  var bilingual = function (name, label, widget, required) {
    return {
      name: name,
      label: label,
      widget: "object",
      collapsed: false,
      required: required !== false,
      fields: [
        { name: "pt", label: "Português", widget: widget || "string", required: required !== false },
        { name: "en", label: "English", widget: widget || "string", required: false },
      ],
    };
  };

  var day = function (name, label, hint, required) {
    return {
      name: name,
      label: label,
      widget: "datetime",
      format: "YYYY-MM-DD",
      date_format: "YYYY-MM-DD",
      time_format: false,
      picker_utc: true,
      required: !!required,
      default: "",
      hint: hint || "",
    };
  };

  window.CMS.init({
    config: {
      load_config_file: false,
      backend: {
        name: "github",
        repo: "seton-collaborative/our-lady-aparecida",
        branch: "main",
        base_url: origin,
        auth_endpoint: "api/auth",
        api_root: origin + "/api/github",
      },
      publish_mode: "editorial_workflow",
      locale: "en", // English for the proof; Portuguese ("pt") before Gabriela starts
      site_url: origin,
      display_url: "https://ourladyofaparecida.org",
      media_folder: "images/uploads",
      public_folder: "/images/uploads",
      collections: [
        {
          name: "events",
          label: "Eventos · Events",
          label_singular: "Evento · Event",
          folder: "content/events",
          extension: "yml",
          format: "yaml",
          create: true,
          delete: true,
          identifier_field: "title.pt",
          slug: "{{fields.start_date}}-{{slug}}",
          summary: "{{start_date}} · {{title.pt}}",
          sortable_fields: ["start_date"],
          fields: [
            bilingual("title", "Título · Title"),
            bilingual("date_label", "Data como aparece no site · Date as shown on the site"),
            day("start_date", "Começa · Starts", "", true),
            day("end_date", "Termina · Ends", "", false),
            { name: "venue", label: "Local · Venue", widget: "string", required: false },
            day("show_from", "Mostrar a partir de · Show from", "Vazio: mostra já · Empty: shows now"),
            day("hide_after", "Esconder depois de · Hide after", "Vazio: fica até ser apagado · Empty: stays until removed"),
          ],
        },
        {
          name: "announcements",
          label: "Avisos · Announcements",
          label_singular: "Aviso · Announcement",
          folder: "content/announcements",
          extension: "yml",
          format: "yaml",
          create: true,
          delete: true,
          identifier_field: "title.pt",
          slug: "{{year}}-{{month}}-{{day}}-{{slug}}",
          summary: "{{title.pt}}",
          fields: [
            bilingual("title", "Título · Title"),
            bilingual("body", "Texto · Text", "text"),
            day("show_from", "Mostrar a partir de · Show from", "Vazio: mostra já · Empty: shows now"),
            day("hide_after", "Esconder depois de · Hide after", "Vazio: fica até ser apagado · Empty: stays until removed"),
          ],
        },
      ],
    },
  });
})();

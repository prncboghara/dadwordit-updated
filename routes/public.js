const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const SEO_CONFIG = require('../seo/config');
const { SITE, LOGO, OG_IMAGE, AREA_SERVED, withBreadcrumb } = require('../seo/schema');

const { getRecentBlogs, getBlogs, getBlog } = require('../controllers/blog');
const { publicConfig: publicQuoteConfig } = require('../controllers/quote');

const dataDir = path.join(__dirname, '../data');

function getData(filename) {
    return JSON.parse(fs.readFileSync(path.join(dataDir, filename), 'utf8'));
}

// Redirect trailing-slash URLs (/about/ -> /about) so each page has one URL
router.use((req, res, next) => {
    if (req.path.length > 1 && req.path.endsWith('/')) {
        const q = req.url.slice(req.path.length);
        return res.redirect(301, req.path.replace(/\/+$/, '') + q);
    }
    next();
});

// Upwork + Clutch social-proof numbers, available to every view as `upwork` / `clutch`
router.use((req, res, next) => {
    try { res.locals.upwork = getData('upwork-config.json'); } catch (e) { res.locals.upwork = null; }
    try { res.locals.clutch = getData('clutch-config.json'); } catch (e) { res.locals.clutch = null; }
    next();
});

function trimMeta(text, max = 160) {
    if (!text) return '';
    const cleaned = String(text).replace(/\s+/g, ' ').trim();
    if (cleaned.length <= max) return cleaned;
    return cleaned.slice(0, max - 1).trimEnd() + '…';
}

function absoluteUrl(url) {
    if (!url) return LOGO;
    if (url.startsWith('http://') || url.startsWith('https://')) return url;
    return `${SITE}${url.startsWith('/') ? url : `/${url}`}`;
}

function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
}

function blogPath(slug) {
    if (!slug) return '';
    if (slug.startsWith('/blog/')) return slug;
    if (slug.startsWith('/')) return `/blog${slug}`;
    return `/blog/${slug}`;
}

function buildPortfolioSeo(project, slug) {
    const stack = (project.technologies || []).join(', ');
    const description = trimMeta(
        project.description ||
        project.outcome ||
        `${project.title}: case study by Dadword IT${stack ? `, built with ${stack}` : ''}. See the screens, tech stack and how we delivered it for the client.`
    );
    const image = absoluteUrl(project.portfolioImg || project.desktopImage || project.images?.[0]);
    const pageUrl = `${SITE}/portfolio/${slug}`;
    const isApp = Array.isArray(project.tags) &&
        project.tags.some(tag => /shopify app|product|saas/i.test(tag));

    const schema = {
        '@context': 'https://schema.org',
        '@type': isApp ? 'SoftwareApplication' : 'CreativeWork',
        name: project.title,
        description,
        url: pageUrl,
        image,
        author: {
            '@type': 'Organization',
            name: 'Dadword IT',
            url: SITE
        }
    };

    if (isApp) {
        schema.applicationCategory = 'BusinessApplication';
        schema.operatingSystem = 'Web';
    }

    return {
        title: `${project.title} | Case Study | Dadword IT`,
        meta: {
            description,
            keywords: Array.isArray(project.tags) ? project.tags.join(', ') : 'web development case study',
            author: 'Dadword IT'
        },
        og: {
            title: project.title,
            description,
            image,
            url: pageUrl,
            type: 'website'
        },
        twitter: {
            card: 'summary_large_image',
            title: project.title,
            description,
            image
        },
        schema: withBreadcrumb(schema, [
            { name: 'Home', url: `${SITE}/` },
            { name: 'Our Work', url: `${SITE}/our-work` },
            { name: project.sortTitle || project.title, url: pageUrl }
        ]),
        canonical: pageUrl
    };
}

const OUR_WORK_FAQ_SCHEMA = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: [
        {
            '@type': 'Question',
            name: 'What kinds of projects are in the Dadword IT portfolio?',
            acceptedAnswer: {
                '@type': 'Answer',
                text: 'Our portfolio includes SaaS products, Shopify stores and configurators, and custom B2B web portals. Each case study covers the problem, stack, and measurable outcome.'
            }
        },
        {
            '@type': 'Question',
            name: 'Do you build Shopify themes, apps or both?',
            acceptedAnswer: {
                '@type': 'Answer',
                text: 'Both. Most of our Shopify work is custom themes and product configurators, such as The Psycle\'s live-pricing sauna configurator and Toxin Dodger\'s custom theme. When a store needs logic a theme can\'t handle, we build a custom app. Every build is custom, not a reskinned template.'
            }
        },
        {
            '@type': 'Question',
            name: 'Can I see more detail on a specific case study?',
            acceptedAnswer: {
                '@type': 'Answer',
                text: 'Yes. Open any project card on this page to read the full case study, including goals, architecture, and results.'
            }
        },
        {
            '@type': 'Question',
            name: 'How do I start a similar project with Dadword IT?',
            acceptedAnswer: {
                '@type': 'Answer',
                text: 'Send a project inquiry via Contact Us, or book a free 30-minute call on Let\'s Talk. We will assess fit and outline next steps.'
            }
        }
    ]
};

router.get('/', async (req, res) => {
    let recent_blogs = await getRecentBlogs();
    res.render('index', {
        recent_blogs: recent_blogs,
        portfolioItems: getData('portfolio-config.json').portfolioItems,
        testimonials: getData('testimonial-config.json').testimonials.filter(t => t.homepage !== false),
        caseStudies: getData('case-studies-config.json').caseStudies,
        clients: getData('client-config.json').clients,
        ...SEO_CONFIG.index,
        trackingId: process.env.G_TRACKING_ID
    });
});

// Customer Story app was discontinued; keep the old case study URL from 404ing
router.get('/portfolio/customer-story', (req, res) => res.redirect(301, '/our-work'));

// Projects removed from the portfolio; keep their old URLs from 404ing
['greeteat', 'lumity', 'organizm', 'every'].forEach(slug =>
    router.get(`/portfolio/${slug}`, (req, res) => res.redirect(301, '/our-work'))
);

// Perfume Online moved to a hyphenated slug
router.get('/portfolio/perfumeonline', (req, res) => res.redirect(301, '/portfolio/perfume-online'));

router.get('/portfolio/:slug', async (req, res) => {
    const slug = req.params.slug;
    let recent_blogs = await getRecentBlogs();
    const project = getData('portfolio-config.json').portfolioItems.find(
        item => item.slug === slug
    );

    if (!project) {
        return res.status(404).render('404');
    }

    res.render('portfolio-detail', {
            relatedService: (s => s ? { slug: s.slug, name: s.name, sub: s.hero.sub } : null)(SERVICE_PAGES.find(s => s.slug === project.service)),
        project,
        ...buildPortfolioSeo(project, slug),
        trackingId: process.env.G_TRACKING_ID,
        recent_blogs: recent_blogs,
    });
});

router.get('/about', async (req, res) => {
    let recent_blogs = await getRecentBlogs();
    const seo = deepClone(SEO_CONFIG.about);
    seo.schema = withBreadcrumb(seo.schema, [
        { name: 'Home', url: `${SITE}/` },
        { name: 'About', url: `${SITE}/about` }
    ]);
    res.render('about', {
        recent_blogs: recent_blogs,
        ...seo,
        trackingId: process.env.G_TRACKING_ID
    });
});

router.get('/service', async (req, res) => {
    let recent_blogs = await getRecentBlogs();
    const seo = deepClone(SEO_CONFIG.service);
    seo.schema = withBreadcrumb(seo.schema, [
        { name: 'Home', url: `${SITE}/` },
        { name: 'Services', url: `${SITE}/service` }
    ]);
    res.render('service', {
        recent_blogs: recent_blogs,
        ...seo,
        trackingId: process.env.G_TRACKING_ID
    });
});

router.get('/our-work', async (req, res) => {
    let recent_blogs = await getRecentBlogs();
    const portfolioItems = getData('portfolio-config.json').portfolioItems;
    const seo = deepClone(SEO_CONFIG.our_work);
    seo.schema.itemListElement = portfolioItems.map((item, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        name: item.sortTitle || item.title,
        url: `${SITE}/portfolio/${item.slug}`
    }));
    seo.schema = withBreadcrumb(seo.schema, [
        { name: 'Home', url: `${SITE}/` },
        { name: 'Our Work', url: `${SITE}/our-work` }
    ]).concat([OUR_WORK_FAQ_SCHEMA]);
    res.render('our-work', {
        recent_blogs: recent_blogs,
        portfolioItems,
        ...seo,
        trackingId: process.env.G_TRACKING_ID
    });
});

router.get('/blog', async (req, res) => {
    let recent_blogs = await getRecentBlogs();
    const blogs = await getBlogs();
    const seo = deepClone(SEO_CONFIG.blog);
    seo.schema.blogPost = (blogs || []).slice(0, 20).map(blog => {
        const slugPath = blogPath(blog.slug || blog.url || '');
        return {
            '@type': 'BlogPosting',
            headline: blog.name || blog.title,
            url: slugPath ? `${SITE}${slugPath}` : undefined,
            datePublished: blog.publishedAt || blog.created || undefined,
            author: {
                '@type': 'Person',
                name: blog.authorName || 'Dadword IT'
            }
        };
    }).filter(post => post.url);
    seo.schema = withBreadcrumb(seo.schema, [
        { name: 'Home', url: `${SITE}/` },
        { name: 'Blog', url: `${SITE}/blog` }
    ]);
    res.render('blog', {
        recent_blogs: recent_blogs,
        ...seo,
        blogs: blogs,
        trackingId: process.env.G_TRACKING_ID
    });
});

router.get('/blog/:slug', async (req, res) => {
    let recent_blogs = await getRecentBlogs();
    const blog = await getBlog(`${req.params.slug}`);
    if (blog && blog.length) {
        const _blog = blog[0];
        const pageUrl = `${SITE}/blog/${req.params.slug}`;
        const metaTitle = _blog.seo?.metaTitle || _blog.name;
        const metaDescription = trimMeta(_blog.seo?.metaDescription || _blog.description || '');
        const image = _blog.main_image || LOGO;

        const svc = serviceForBlog(_blog);
        res.render('blog-single', {
            recent_blogs: recent_blogs,
            blog: _blog,
            relatedService: svc ? { slug: svc.slug, name: svc.name, sub: svc.hero.sub, cta: svc.hero.cta } : null,
            trackingId: process.env.G_TRACKING_ID,
            title: metaTitle.length > 55 ? metaTitle : `${metaTitle} | Dadword IT`,
            meta: {
                description: metaDescription,
                author: _blog.authorName
            },
            og: {
                title: metaTitle,
                description: metaDescription,
                image,
                url: pageUrl,
                type: 'article'
            },
            twitter: {
                card: 'summary_large_image',
                title: metaTitle,
                description: metaDescription,
                image
            },
            schema: withBreadcrumb({
                '@context': 'https://schema.org',
                '@type': 'BlogPosting',
                headline: metaTitle,
                description: metaDescription,
                image,
                datePublished: _blog.publishedAt || undefined,
                author: {
                    '@type': 'Person',
                    name: _blog.authorName || 'Dadword IT'
                },
                publisher: {
                    '@type': 'Organization',
                    name: 'Dadword IT',
                    logo: {
                        '@type': 'ImageObject',
                        url: LOGO
                    }
                },
                mainEntityOfPage: {
                    '@type': 'WebPage',
                    '@id': pageUrl
                }
            }, [
                { name: 'Home', url: `${SITE}/` },
                { name: 'Blog', url: `${SITE}/blog` },
                { name: metaTitle, url: pageUrl }
            ]),
            canonical: pageUrl
        });
    } else {
        res.status(404).render('blog-single', {
            blog: null,
            recent_blogs: recent_blogs,
            trackingId: process.env.G_TRACKING_ID,
            title: 'Article Not Found | Dadword IT',
            meta: { description: '' },
            og: null, twitter: null, schema: null, canonical: null
        });
    }
});

router.get('/career', async (req, res) => {
    let recent_blogs = await getRecentBlogs();
    const seo = deepClone(SEO_CONFIG.career);
    seo.schema = withBreadcrumb(seo.schema, [
        { name: 'Home', url: `${SITE}/` },
        { name: 'Careers', url: `${SITE}/career` }
    ]);
    res.render('career', {
        recent_blogs: recent_blogs,
        ...seo,
        trackingId: process.env.G_TRACKING_ID
    });
});

// ---------------------------------------------------------------------------
// Service landing pages: one data file per page in data/services/<slug>.json,
// all rendered by views/service-page.ejs
// ---------------------------------------------------------------------------
const servicesDir = path.join(dataDir, 'services');
const SERVICE_PAGES = fs.readdirSync(servicesDir)
    .filter(f => f.endsWith('.json'))
    .map(f => ({ slug: f.replace(/\.json$/, ''), ...JSON.parse(fs.readFileSync(path.join(servicesDir, f), 'utf8')) }))
    .sort((a, b) => (a.order || 99) - (b.order || 99));

function buildServiceSeo(svc) {
    const pageUrl = `${SITE}/${svc.slug}`;
    const service = {
        '@context': 'https://schema.org',
        '@type': 'Service',
        name: svc.name,
        serviceType: svc.seo.serviceType,
        description: svc.seo.schemaDescription,
        provider: { '@type': 'Organization', name: 'Dadword IT', url: SITE },
        areaServed: AREA_SERVED,
        hasOfferCatalog: {
            '@type': 'OfferCatalog',
            name: `${svc.name} services`,
            itemListElement: svc.build.cards.map(c => ({ '@type': 'Offer', itemOffered: { '@type': 'Service', name: c.t } }))
        }
    };
    const faq = {
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        mainEntity: svc.faq.map(f => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } }))
    };
    return {
        title: svc.seo.title,
        meta: { description: svc.seo.description, keywords: svc.seo.keywords, author: 'Dadword IT' },
        og: { title: svc.seo.ogTitle, description: svc.seo.ogDescription, image: OG_IMAGE, url: pageUrl, type: 'website' },
        twitter: { card: 'summary_large_image', title: svc.seo.ogTitle, description: svc.seo.ogDescription, image: OG_IMAGE },
        schema: [
            ...withBreadcrumb(service, [
                { name: 'Home', url: `${SITE}/` },
                { name: 'Services', url: `${SITE}/service` },
                { name: svc.name, url: pageUrl }
            ]),
            faq
        ],
        canonical: pageUrl
    };
}

const serviceBySlug = slug => SERVICE_PAGES.find(s => s.slug === slug) || null;

// Pick the service page a blog post should point readers to, from its title/tags.
const BLOG_SERVICE_RULES = [
    [/shopify|e-?commerce/i, 'shopify-app-development'],
    [/saas|mvp/i, 'saas-development'],
    [/\bai\b|automation|deepseek|chatgpt|llm/i, 'ai-development'],
    [/security|legacy|hidden costs|custom wins/i, 'legacy-modernization']
];
function serviceForBlog(blog) {
    const text = [blog.name, blog.seo && blog.seo.metaTitle, ...(blog.tags || []).map(t => t.name || t)].join(' ');
    const rule = BLOG_SERVICE_RULES.find(([re]) => re.test(text));
    return serviceBySlug(rule ? rule[1] : 'web-portal-development');
}

SERVICE_PAGES.forEach(svc => {
    router.get(`/${svc.slug}`, async (req, res) => {
        const recent_blogs = await getRecentBlogs();
        const caseStudies = getData('case-studies-config.json').caseStudies;
        const portfolio = getData('portfolio-config.json').portfolioItems;
        const testimonials = getData('testimonial-config.json').testimonials;
        const p = svc.proof || {};
        res.render('service-page', {
            recent_blogs,
            svc,
            proof: {
                caseStudy: p.caseStudy ? caseStudies.find(c => c.title === p.caseStudy) || null : null,
                recent: p.recent || null,
                portfolio: (p.portfolio || []).map(slug => portfolio.find(x => x.slug === slug)).filter(Boolean),
                quote: p.quote ? testimonials.find(t => t.name === p.quote) || null : null
            },
            otherServices: SERVICE_PAGES.filter(o => o.slug !== svc.slug).map(o => ({ slug: o.slug, name: o.name })),
            ...buildServiceSeo(svc),
            trackingId: process.env.G_TRACKING_ID
        });
    });
});

router.get('/white-label', async (req, res) => {
    let recent_blogs = await getRecentBlogs();
    const seo = deepClone(SEO_CONFIG.white_label);
    const whiteLabelFaq = getData('white-label-config.json').faq;
    const faqSchema = {
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        mainEntity: whiteLabelFaq.map(f => ({
            '@type': 'Question',
            name: f.q,
            acceptedAnswer: { '@type': 'Answer', text: f.a }
        }))
    };
    seo.schema = [
        ...[].concat(withBreadcrumb(seo.schema, [
            { name: 'Home', url: `${SITE}/` },
            { name: 'White Label', url: `${SITE}/white-label` }
        ])),
        faqSchema
    ];
    res.render('white-label', {
        recent_blogs: recent_blogs,
        testimonials: getData('testimonial-config.json').testimonials,
        whiteLabelFaq,
        ...seo,
        trackingId: process.env.G_TRACKING_ID
    });
});

router.get('/get-a-quote', async (req, res) => {
    const recent_blogs = await getRecentBlogs();
    const quote = publicQuoteConfig(); // labels only; prices stay on the server
    const seo = deepClone(SEO_CONFIG.get_a_quote);
    seo.schema = [
        ...[].concat(withBreadcrumb(seo.schema, [
            { name: 'Home', url: `${SITE}/` },
            { name: 'Get a Quote', url: `${SITE}/get-a-quote` }
        ])),
        {
            '@context': 'https://schema.org',
            '@type': 'FAQPage',
            mainEntity: quote.faq.map(f => ({
                '@type': 'Question',
                name: f.q,
                acceptedAnswer: { '@type': 'Answer', text: f.a }
            }))
        }
    ];
    res.render('get-a-quote', {
        recent_blogs,
        quote,
        selectedType: typeof req.query.type === 'string' ? req.query.type : '',
        ...seo,
        trackingId: process.env.G_TRACKING_ID
    });
});

router.get('/lets-talk', async (req, res) => {
    let recent_blogs = await getRecentBlogs();
    const seo = deepClone(SEO_CONFIG.lets_talk);
    seo.schema = withBreadcrumb(seo.schema, [
        { name: 'Home', url: `${SITE}/` },
        { name: 'Book a Call', url: `${SITE}/lets-talk` }
    ]);
    res.render('lets-talk', {
        recent_blogs: recent_blogs,
        ...seo,
        trackingId: process.env.G_TRACKING_ID
    });
});

router.get('/contact-us', async (req, res) => {
    let recent_blogs = await getRecentBlogs();
    const seo = deepClone(SEO_CONFIG.contact_us);
    seo.schema = withBreadcrumb(seo.schema, [
        { name: 'Home', url: `${SITE}/` },
        { name: 'Contact', url: `${SITE}/contact-us` }
    ]);
    res.render('contact-us', {
        recent_blogs: recent_blogs,
        ...seo,
        trackingId: process.env.G_TRACKING_ID
    });
});

router.get('/faq', async (req, res) => {
    let recent_blogs = await getRecentBlogs();
    const seo = deepClone(SEO_CONFIG.customer_faq);
    seo.schema = withBreadcrumb(seo.schema, [
        { name: 'Home', url: `${SITE}/` },
        { name: 'FAQ', url: `${SITE}/faq` }
    ]);
    res.render('faq', {
        recent_blogs: recent_blogs,
        ...seo,
        trackingId: process.env.G_TRACKING_ID
    });
});

router.get('/privacy-policy', async (req, res) => {
    let recent_blogs = await getRecentBlogs();
    const seo = deepClone(SEO_CONFIG.privacy_policy);
    seo.schema = withBreadcrumb(null, [
        { name: 'Home', url: `${SITE}/` },
        { name: 'Privacy Policy', url: `${SITE}/privacy-policy` }
    ]);
    res.render('privacy-policy', {
        recent_blogs: recent_blogs,
        ...seo,
        trackingId: process.env.G_TRACKING_ID
    });
});

router.get('/terms-and-conditions', async (req, res) => {
    let recent_blogs = await getRecentBlogs();
    const seo = deepClone(SEO_CONFIG.terms_and_condition);
    seo.schema = withBreadcrumb(null, [
        { name: 'Home', url: `${SITE}/` },
        { name: 'Terms', url: `${SITE}/terms-and-conditions` }
    ]);
    res.render('terms-and-conditions', {
        recent_blogs: recent_blogs,
        ...seo,
        trackingId: process.env.G_TRACKING_ID
    });
});

router.get('/sitemap.xml', async (req, res) => {
    const lastmod = new Date().toISOString().split('T')[0];
    const staticPaths = [
        '/',
        '/about',
        '/service',
        ...SERVICE_PAGES.map(svc => `/${svc.slug}`),
        '/white-label',
        '/get-a-quote',
        '/our-work',
        '/blog',
        '/career',
        '/lets-talk',
        '/contact-us',
        '/faq',
        '/privacy-policy',
        '/terms-and-conditions'
    ];

    const portfolioPaths = getData('portfolio-config.json').portfolioItems.map(
        item => `/portfolio/${item.slug}`
    );

    let blogPaths = [];
    try {
        const blogs = await getBlogs();
        blogPaths = (blogs || []).map(blog => blogPath(blog.slug || '')).filter(Boolean);
    } catch (e) {
        blogPaths = [];
    }

    const urls = [...staticPaths, ...portfolioPaths, ...blogPaths];
    const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(loc => `  <url>
    <loc>${SITE}${loc === '/' ? '/' : loc}</loc>
    <lastmod>${lastmod}</lastmod>
  </url>`).join('\n')}
</urlset>
`;

    res.type('application/xml').send(body);
});

module.exports = router;

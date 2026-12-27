/* ==========================================================================
   AsCoachPT — scena 3D della home
   Nastro liquido in Three.js, guidato da scroll (GSAP/ScrollTrigger) e cursore.
   Il modulo viene caricato una sola volta da App.razor e si riaggancia alle
   navigazioni enhanced di Blazor; sulle pagine interne non importa Three.js.
   ========================================================================== */

(() => {
    "use strict";

    const HOME_SELECTOR = "#home-3d";
    const STAGE_SELECTOR = ".webgl-stage";
    const CANVAS_SELECTOR = "#home-3d-canvas";

    let controller = null;
    let pending = null;
    let syncQueued = false;
    let syncToken = 0;
    const stageRetries = new WeakMap();

    const vertexShader = /* glsl */ `
        uniform float uTime;
        uniform float uProgress;
        uniform float uPointerVelocity;
        uniform vec2 uPointer;
        uniform float uScrollVelocity;
        uniform float uSeed;
        uniform float uAmp;

        varying vec2 vUv;
        varying vec3 vWorld;
        varying vec3 vNormal;
        varying vec3 vViewPosition;
        varying float vWave;

        void main() {
            vUv = uv;

            vec3 pos = position;
            float u = uv.x;
            float v = uv.y;
            float t = uTime + uSeed;

            float wave = sin(u * 6.2 + t * 0.65) * 0.18
                       + sin(u * 13.0 - t * 0.90 + v * 2.2) * 0.06
                       + cos(v * 5.0 + u * 8.0 + t * 0.42) * 0.05;

            float amp = (0.72 + uProgress * 1.20 + uPointerVelocity * 0.55) * uAmp;
            pos.z += wave * amp;
            pos.y += sin(u * 4.0 + t * 0.42) * 0.20;
            pos.z += uScrollVelocity * 0.45 * sin(u * 10.0 - t * 1.8) * uAmp;

            vec2 pointerUv = uPointer * 0.5 + 0.5;
            float pointerDistance = distance(vec2(u, v), pointerUv);
            pos.z += (1.0 - smoothstep(0.0, 0.42, pointerDistance)) * (0.24 + uPointerVelocity * 0.35) * uAmp;
            pos.x += uPointer.x * 0.06 * sin(u * 3.0 + t * 0.30);
            pos.y += uPointer.y * 0.05;

            // Normali analitiche della superficie: il rilievo del nastro non è
            // più illuminato come un piano, ma seguendo le onde e i filamenti.
            float dWaveU = cos(u * 6.2 + t * 0.65) * 6.2 * 0.18
                         + cos(u * 13.0 - t * 0.90 + v * 2.2) * 13.0 * 0.06
                         - sin(v * 5.0 + u * 8.0 + t * 0.42) * 8.0 * 0.05;
            float dWaveV = -sin(v * 5.0 + u * 8.0 + t * 0.42) * 5.0 * 0.05;
            dWaveU += cos(u * 4.0 + t * 0.42) * 4.0 * 0.20;
            dWaveU += uScrollVelocity * 0.45 * cos(u * 10.0 - t * 1.8) * 10.0;
            vec3 bentNormal = normalize(normal + vec3(-dWaveU * amp * 0.075, -dWaveV * amp * 0.16, 0.0));
            float micro = sin(vUv.x * 210.0 + vUv.y * 32.0 - t * 1.8);
            bentNormal = normalize(bentNormal + vec3(micro * 0.010, 0.0, 0.0));

            vWorld = (modelMatrix * vec4(pos, 1.0)).xyz;
            vWave = wave;
            vNormal = normalize(normalMatrix * bentNormal);
            vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
            vViewPosition = -mvPosition.xyz;
            gl_Position = projectionMatrix * mvPosition;
        }
    `;

    const fragmentShader = /* glsl */ `
        uniform float uTime;
        uniform float uSeed;
        uniform float uOpacity;
        uniform vec3 uColorDeep;
        uniform vec3 uColorMid;
        uniform vec3 uColorLight;
        uniform vec3 uColorBone;

        varying vec2 vUv;
        varying vec3 vNormal;
        varying vec3 vViewPosition;
        varying float vWave;

        void main() {
            float edge = smoothstep(0.0, 0.040, vUv.y) * (1.0 - smoothstep(0.960, 1.0, vUv.y));
            float endFade = smoothstep(0.0, 0.030, vUv.x) * (1.0 - smoothstep(0.970, 1.0, vUv.x));
            float band = smoothstep(0.04, 0.42, vUv.y) * (1.0 - smoothstep(0.58, 1.0, vUv.y));

            vec3 color = mix(uColorDeep, uColorMid, smoothstep(0.0, 0.68, vUv.y));
            color = mix(color, uColorLight, smoothstep(0.56, 0.94, vUv.y));
            color = mix(color, uColorBone, smoothstep(0.84, 1.0, vUv.y) * 0.40);

            float lip = (1.0 - smoothstep(0.0, 0.035, vUv.y)) * smoothstep(0.0, 0.012, vUv.y);
            color += uColorBone * lip * 0.34;

            float sheen = exp(-pow((vUv.y - 0.68) / 0.06, 2.0));
            color += uColorBone * sheen * 0.15;

            float flow = sin(vUv.x * 32.0 - uTime * 1.10 + vUv.y * 6.5 + uSeed * 1.7);
            float filament = smoothstep(0.70, 1.0, flow);
            color += uColorBone * filament * (0.028 + band * 0.055);

            float thread = sin(vUv.x * 96.0 + vUv.y * 22.0 - uTime * 2.0 + uSeed * 4.0);
            color += uColorLight * smoothstep(0.86, 1.0, thread) * (0.020 + band * 0.040);
            color *= 1.0 - smoothstep(0.70, 1.0, -thread) * 0.045;

            float currentLine = exp(-pow((vUv.y - (0.52 + sin(vUv.x * 4.2 - uTime * 0.65) * 0.14)) / 0.020, 2.0));
            color += uColorBone * currentLine * (0.08 + band * 0.12);

            float topEdge = smoothstep(0.90, 0.975, vUv.y) * (1.0 - smoothstep(0.975, 1.0, vUv.y));
            color += uColorBone * topEdge * 0.10;

            float under = smoothstep(0.02, 0.10, vUv.y) * (1.0 - smoothstep(0.10, 0.24, vUv.y));
            color *= 1.0 - under * 0.10;

            float sweepPos = fract(uTime * 0.035 + uSeed * 0.13);
            float sweep = exp(-pow((vUv.x - sweepPos) / 0.105, 2.0));
            color += uColorBone * sweep * band * 0.12;

            float bristle = smoothstep(0.20, 1.0, abs(vWave) * 2.0);
            color += uColorLight * bristle * 0.055;

            float grain = fract(sin(dot(vUv * vec2(127.1, 311.7), vec2(12.9898, 78.233)) + uTime * 0.11) * 43758.5453);
            color += (grain - 0.5) * 0.018;

            vec3 normal = normalize(vNormal);
            vec3 viewDirection = normalize(vViewPosition);
            vec3 lightDirection = normalize(vec3(-0.38, 0.86, 0.58));
            vec3 halfVector = normalize(lightDirection + viewDirection);

            float ndl = abs(dot(normal, lightDirection));
            float diffuse = 0.48 + 0.52 * ndl;
            float fresnel = pow(1.0 - abs(dot(normal, viewDirection)), 2.6);
            float specular = pow(abs(dot(normal, halfVector)), 80.0);
            float rim = pow(1.0 - abs(dot(normal, viewDirection)), 1.35);

            color *= diffuse;
            color += uColorBone * fresnel * 0.14;
            color += uColorBone * specular * (0.16 + 0.34 * band);
            color += uColorLight * rim * 0.05;

            float facing = gl_FrontFacing ? 1.0 : 0.58;
            color *= facing;

            float alpha = edge * endFade * (0.20 + 0.80 * band) * uOpacity;
            gl_FragColor = vec4(color, alpha);

            #include <colorspace_fragment>
        }
    `;

    function createRibbonGeometry(THREE, columns, rows, length, width) {
        const count = (columns + 1) * (rows + 1);
        const positions = new Float32Array(count * 3);
        const uvs = new Float32Array(count * 2);
        const indices = [];
        let p = 0;
        let uv = 0;

        for (let row = 0; row <= rows; row++) {
            const v = row / rows;

            for (let column = 0; column <= columns; column++) {
                const u = column / columns;
                const x = (u - 0.5) * length;
                const centerY = Math.sin(u * Math.PI * 1.35) * 0.42;
                const centerZ = Math.sin(u * Math.PI * 1.20) * 0.80;
                const twist = Math.sin(u * Math.PI * 1.65 + 0.55) * 0.92;
                const across = (v - 0.5) * width;

                positions[p++] = x;
                positions[p++] = centerY + Math.cos(twist) * across;
                positions[p++] = centerZ + Math.sin(twist) * across;

                uvs[uv++] = u;
                uvs[uv++] = v;
            }
        }

        for (let row = 0; row < rows; row++) {
            for (let column = 0; column < columns; column++) {
                const a = row * (columns + 1) + column;
                const b = a + 1;
                const c = a + columns + 1;
                const d = c + 1;

                indices.push(a, b, d, a, d, c);
            }
        }

        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
        geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
        geometry.setIndex(indices);
        geometry.computeVertexNormals();
        geometry.computeBoundingSphere();
        return geometry;
    }

    function createMaterial(THREE, palette, options) {
        return new THREE.ShaderMaterial({
            uniforms: {
                uTime: { value: 0 },
                uProgress: { value: 0 },
                uPointerVelocity: { value: 0 },
                uPointer: { value: new THREE.Vector2() },
                uScrollVelocity: { value: 0 },
                uSeed: { value: options.seed },
                uAmp: { value: options.amp },
                uOpacity: { value: options.opacity },
                uColorDeep: { value: new THREE.Color(palette.deep) },
                uColorMid: { value: new THREE.Color(palette.mid) },
                uColorLight: { value: new THREE.Color(palette.light) },
                uColorBone: { value: new THREE.Color(palette.bone) }
            },
            vertexShader,
            fragmentShader,
            transparent: true,
            depthWrite: false,
            depthTest: true,
            side: THREE.DoubleSide,
            blending: options.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
            toneMapped: false
        });
    }

    function createDust(THREE, count, mobile) {
        const positions = new Float32Array(count * 3);

        for (let i = 0; i < count; i++) {
            const stride = i * 3;
            positions[stride] = (Math.random() - 0.5) * 10.5;
            positions[stride + 1] = (Math.random() - 0.5) * 5.5;
            positions[stride + 2] = (Math.random() - 0.5) * 4.0 - 0.8;
        }

        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));

        const material = new THREE.PointsMaterial({
            color: 0xd9f58f,
            size: mobile ? 0.018 : 0.013,
            sizeAttenuation: true,
            transparent: true,
            opacity: 0.52,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            toneMapped: false
        });

        const points = new THREE.Points(geometry, material);
        points.frustumCulled = false;
        return points;
    }

    async function init(root) {
        const stage = root.querySelector(STAGE_SELECTOR);
        const canvas = root.querySelector(CANVAS_SELECTOR);

        if (!stage || !canvas) {
            // Durante la resa progressiva Blazor può creare il root prima dei figli.
            // Riprova per un breve periodo, senza lasciare un loop aperto.
            const attempts = stageRetries.get(root) || 0;
            if (root.isConnected && attempts < 12) {
                stageRetries.set(root, attempts + 1);
                window.setTimeout(scheduleSync, 90);
            }
            return null;
        }

        stageRetries.delete(root);

        const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        const coarsePointer = window.matchMedia("(pointer: coarse)").matches;
        const mobile = window.matchMedia("(max-width: 767.98px)").matches;
        const finePointer = window.matchMedia("(pointer: fine)").matches;

        let THREE;

        try {
            THREE = await import("three");
        } catch (error) {
            markFallback(root, stage, error);
            return null;
        }

        if (
            document.querySelector(HOME_SELECTOR) !== root ||
            root.querySelector(CANVAS_SELECTOR) !== canvas ||
            root.querySelector(STAGE_SELECTOR) !== stage
        ) {
            return null;
        }

        let renderer;

        try {
            renderer = new THREE.WebGLRenderer({
                canvas,
                alpha: true,
                antialias: !mobile,
                powerPreference: "high-performance",
                stencil: false
            });
        } catch (error) {
            markFallback(root, stage, error);
            return null;
        }

        renderer.setClearColor(0x000000, 0);
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.NoToneMapping;

        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
        const group = new THREE.Group();
        const dustGroup = new THREE.Group();
        scene.add(group);
        scene.add(dustGroup);

        const mainMaterial = createMaterial(
            THREE,
            { deep: "#0a1410", mid: "#3d5a24", light: "#b9da6b", bone: "#f4f1e5" },
            { seed: 0.0, amp: 1.0, opacity: 0.92, additive: false }
        );
        const echoMaterial = createMaterial(
            THREE,
            { deep: "#0b1710", mid: "#3b5125", light: "#8fa94a", bone: "#d9f58f" },
            { seed: 2.4, amp: 1.20, opacity: 0.055, additive: true }
        );

        const geometry = createRibbonGeometry(
            THREE,
            mobile ? 180 : 320,
            mobile ? 16 : 28,
            9.5,
            mobile ? 1.55 : 1.28
        );

        const mainMesh = new THREE.Mesh(geometry, mainMaterial);
        mainMesh.frustumCulled = false;
        mainMesh.renderOrder = 2;
        group.add(mainMesh);

        const echoMesh = new THREE.Mesh(geometry, echoMaterial);
        echoMesh.frustumCulled = false;
        echoMesh.renderOrder = 1;
        echoMesh.scale.set(1.03, 1.18, 1.0);
        echoMesh.position.set(0, 0, -1.35);
        echoMesh.rotation.z = -0.12;
        group.add(echoMesh);

        const dust = createDust(THREE, mobile ? 170 : 520, mobile);
        dust.renderOrder = 0;
        dustGroup.add(dust);

        const pointer = new THREE.Vector2();
        const pointerTarget = new THREE.Vector2();
        const sceneState = { progress: 0 };

        let smoothProgress = 0;
        let pointerEnergy = 0;
        let scrollEnergy = 0;
        let scrollEnergyTarget = 0;
        let time = 0;
        let lastTime = performance.now();
        let animationFrame = 0;
        let running = false;
        let firstFrame = true;
        let resizeTimer = 0;
        let baseCameraZ = 6.6;
        let baseRotX = -0.06;
        let baseRotY = -0.24;
        let baseRotZ = -0.28;
        let basePosY = -0.08;
        let portrait = false;
        let disposed = false;

        function applyLayout() {
            const width = Math.max(1, window.innerWidth);
            const height = Math.max(1, window.innerHeight);
            const aspect = width / height;
            portrait = width < 768 || aspect < 0.85;

            camera.aspect = aspect;
            camera.fov = portrait ? 54 : 42;
            baseCameraZ = portrait ? 8.6 : 6.6;
            baseRotX = portrait ? 0.16 : -0.06;
            baseRotY = portrait ? -0.10 : -0.24;
            baseRotZ = portrait ? -0.62 : -0.28;
            basePosY = portrait ? 0.05 : -0.08;
            camera.position.set(0, 0, baseCameraZ);
            camera.lookAt(0, 0, 0);
            camera.updateProjectionMatrix();

            renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, portrait ? 1.40 : 2.0));
            renderer.setSize(width, height, false);

            const scale = portrait
                ? 0.68
                : Math.min(1.12, Math.max(0.90, aspect / 1.50));

            group.scale.setScalar(scale);
            group.position.set(portrait ? 0.15 : 0.60, basePosY, 0);
            group.rotation.set(baseRotX, baseRotY, baseRotZ);

            if (reduceMotion) {
                renderFrame(performance.now());
            }
        }

        function renderFrame(now) {
            if (disposed) {
                return;
            }

            const delta = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
            lastTime = now;
            time += delta;

            smoothProgress += (sceneState.progress - smoothProgress) * 0.075;
            pointer.lerp(pointerTarget, 0.08);
            pointerEnergy *= 0.93;
            scrollEnergy += (scrollEnergyTarget - scrollEnergy) * 0.10;
            scrollEnergyTarget *= 0.90;

            mainMaterial.uniforms.uTime.value = time;
            mainMaterial.uniforms.uProgress.value = smoothProgress;
            mainMaterial.uniforms.uPointerVelocity.value = pointerEnergy;
            mainMaterial.uniforms.uPointer.value.copy(pointer);
            mainMaterial.uniforms.uScrollVelocity.value = scrollEnergy;

            echoMaterial.uniforms.uTime.value = time + 0.8;
            echoMaterial.uniforms.uProgress.value = smoothProgress;
            echoMaterial.uniforms.uPointerVelocity.value = pointerEnergy;
            echoMaterial.uniforms.uPointer.value.copy(pointer);
            echoMaterial.uniforms.uScrollVelocity.value = scrollEnergy;

            camera.position.z = baseCameraZ - smoothProgress * 1.65;
            camera.position.y = smoothProgress * 0.35;
            camera.lookAt(0, 0, 0);

            // Negli ultimi tratti il nastro scende verso il footer: così la
            // scena resta visibile anche sotto la chiusura della home.
            const footerDrift = Math.max(0, (smoothProgress - 0.70) / 0.30);
            const footerShift = footerDrift * footerDrift * (portrait ? 1.15 : 1.35);

            group.rotation.x = baseRotX - smoothProgress * 0.16 + pointer.y * 0.08;
            group.rotation.y = baseRotY + smoothProgress * 0.55 + pointer.x * 0.12;
            group.rotation.z = baseRotZ + smoothProgress * 0.45 + pointer.x * 0.04;
            group.position.y = basePosY + smoothProgress * 0.25 + Math.sin(time * 0.30) * 0.02 - footerShift;

            dustGroup.rotation.z = time * 0.008;
            dustGroup.rotation.y = pointer.x * 0.05;
            dustGroup.position.y = smoothProgress * 0.15;

            renderer.render(scene, camera);

            if (firstFrame) {
                firstFrame = false;
                root.classList.remove("webgl-unavailable");
                stage.classList.remove("is-fallback");
                root.classList.add("webgl-ready");
                stage.classList.add("is-ready");
            }
        }

        function frame(now) {
            if (!running) {
                return;
            }

            animationFrame = window.requestAnimationFrame(frame);
            renderFrame(now);
        }

        function startLoop() {
            if (running || reduceMotion || document.hidden) {
                return;
            }

            running = true;
            lastTime = performance.now();
            animationFrame = window.requestAnimationFrame(frame);
        }

        function stopLoop() {
            running = false;
            window.cancelAnimationFrame(animationFrame);
        }

        function onVisibilityChange() {
            if (document.hidden) {
                stopLoop();
            } else {
                startLoop();
            }
        }

        function onPointerMove(event) {
            if (event.pointerType && event.pointerType !== "mouse") {
                return;
            }

            const nextX = (event.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
            const nextY = -((event.clientY / Math.max(1, window.innerHeight)) * 2 - 1);

            pointerEnergy = Math.min(1, pointerEnergy + Math.hypot(nextX - pointerTarget.x, nextY - pointerTarget.y) * 0.55);
            pointerTarget.set(nextX, nextY);
        }

        function onPointerLeave() {
            pointerTarget.set(0, 0);
        }

        function onResize() {
            window.clearTimeout(resizeTimer);
            resizeTimer = window.setTimeout(() => {
                applyLayout();
                window.ScrollTrigger?.refresh();
                if (reduceMotion) {
                    renderFrame(performance.now());
                }
            }, 120);
        }

        function onContextLost(event) {
            event.preventDefault();
            stopLoop();
            root.classList.remove("webgl-ready");
            stage.classList.add("is-fallback");
        }

        let scrollTween = null;
        let heroTween = null;
        let heroMetaTween = null;
        let lenis = null;
        let lenisTicker = null;
        let fallbackScroll = null;

        const gsap = window.gsap;
        const ScrollTrigger = window.ScrollTrigger;

        if (gsap && ScrollTrigger) {
            gsap.registerPlugin(ScrollTrigger);
            ScrollTrigger.config({ ignoreMobileResize: true });

            scrollTween = gsap.to(sceneState, {
                progress: 1,
                ease: "none",
                scrollTrigger: {
                    trigger: root,
                    start: "top top",
                    end: "bottom bottom",
                    scrub: 1.15,
                    invalidateOnRefresh: true
                }
            });

            if (!reduceMotion) {
                const heroSection = root.querySelector(".hero-section");
                const heroContent = root.querySelector(".hero-content");
                const heroMeta = root.querySelector(".hero-meta");

                if (heroSection && heroContent) {
                    heroTween = gsap.to(heroContent, {
                        yPercent: mobile ? -6 : -10,
                        opacity: 0.28,
                        ease: "none",
                        scrollTrigger: {
                            trigger: heroSection,
                            start: "top top",
                            end: "bottom top",
                            scrub: true
                        }
                    });
                }

                if (heroSection && heroMeta) {
                    heroMetaTween = gsap.to(heroMeta, {
                        opacity: 0,
                        ease: "none",
                        scrollTrigger: {
                            trigger: heroSection,
                            start: "top top",
                            end: "32% top",
                            scrub: true
                        }
                    });
                }
            }
        } else {
            fallbackScroll = () => {
                const rectangle = root.getBoundingClientRect();
                const total = Math.max(1, root.offsetHeight - window.innerHeight);
                sceneState.progress = Math.min(1, Math.max(0, -rectangle.top / total));
            };

            window.addEventListener("scroll", fallbackScroll, { passive: true });
            fallbackScroll();
        }

        if (!reduceMotion && !coarsePointer && gsap && ScrollTrigger && window.Lenis) {
            try {
                lenis = new window.Lenis({
                    duration: 1.10,
                    smoothWheel: true,
                    wheelMultiplier: 1.0,
                    touchMultiplier: 1.25,
                    autoRaf: false
                });

                window.__asCoachLenis = lenis;

                lenis.on("scroll", () => {
                    ScrollTrigger.update();
                });

                lenis.on("scroll", (event) => {
                    if (event && typeof event.velocity === "number") {
                        scrollEnergyTarget = Math.min(1, Math.abs(event.velocity) * 0.035);
                    }
                });

                lenisTicker = (tickTime) => {
                    lenis.raf(tickTime * 1000);
                };

                gsap.ticker.add(lenisTicker);
                gsap.ticker.lagSmoothing(0);
            } catch (error) {
                lenis = null;
                window.__asCoachLenis = null;
            }
        }

        if (reduceMotion) {
            sceneState.progress = 0.32;
            smoothProgress = 0.32;
            applyLayout();
            renderFrame(performance.now());
        } else {
            applyLayout();
            startLoop();
        }

        window.setTimeout(() => {
            window.ScrollTrigger?.refresh();
        }, 350);

        window.addEventListener("resize", onResize, { passive: true });
        window.addEventListener("orientationchange", onResize, { passive: true });
        document.addEventListener("visibilitychange", onVisibilityChange);
        canvas.addEventListener("webglcontextlost", onContextLost, false);

        if (finePointer && !reduceMotion) {
            window.addEventListener("pointermove", onPointerMove, { passive: true });
            window.addEventListener("pointerleave", onPointerLeave, { passive: true });
        }

        const onLoad = () => window.ScrollTrigger?.refresh();
        window.addEventListener("load", onLoad, { once: true });

        return {
            root,
            stage,
            canvas,
            dispose() {
                disposed = true;
                stopLoop();
                window.clearTimeout(resizeTimer);

                window.removeEventListener("resize", onResize);
                window.removeEventListener("orientationchange", onResize);
                window.removeEventListener("load", onLoad);
                document.removeEventListener("visibilitychange", onVisibilityChange);
                window.removeEventListener("pointermove", onPointerMove);
                window.removeEventListener("pointerleave", onPointerLeave);
                canvas.removeEventListener("webglcontextlost", onContextLost);

                if (fallbackScroll) {
                    window.removeEventListener("scroll", fallbackScroll);
                }

                if (heroTween) {
                    heroTween.scrollTrigger?.kill();
                    heroTween.kill();
                }

                if (heroMetaTween) {
                    heroMetaTween.scrollTrigger?.kill();
                    heroMetaTween.kill();
                }

                if (scrollTween) {
                    scrollTween.scrollTrigger?.kill();
                    scrollTween.kill();
                }

                if (lenisTicker && gsap) {
                    gsap.ticker.remove(lenisTicker);
                }

                if (lenis) {
                    if (window.__asCoachLenis === lenis) {
                        window.__asCoachLenis = null;
                    }
                    lenis.destroy();
                }

                geometry.dispose();
                mainMaterial.dispose();
                echoMaterial.dispose();
                dust.geometry.dispose();
                dust.material.dispose();
                renderer.dispose();
                renderer.forceContextLoss?.();

                // Non togliere is-ready/webgl-ready durante un riallineamento
                // transitorio del DOM: la home resterebbe un istante senza scena.
                // Quando si lascia la home i nodi vengono rimossi da Blazor.
                if (!document.querySelector(HOME_SELECTOR)) {
                    root.classList.remove("webgl-ready");
                    stage.classList.remove("is-ready");
                    clearHomeTheme();
                }
            }
        };
    }

    function clearHomeTheme() {
        // Durante l'idratazione o una navigazione enhanced il nodo home può
        // sparire per un frame: sul percorso home non rimuovere la notte verde.
        if (location.pathname !== "/") {
            document.body.classList.remove("home-3d-active");
        }
    }

    function markFallback(root, stage, error) {
        stage.classList.add("is-fallback");
        root.classList.add("webgl-unavailable");
        // Anche senza WebGL la home mantiene la sua notte verde: il fallback
        // CSS è già parte della scena, non deve far riapparire la pagina chiara.
        if (window.console && console.warn) {
            console.warn("AsCoach 3D: fallback attivo.", error);
        }
    }

    function sync() {
        syncQueued = false;

        const root = document.querySelector(HOME_SELECTOR);

        if (!root) {
            syncToken++;
            pending = null;
            if (controller) {
                controller.dispose();
                controller = null;
            }
            clearHomeTheme();
            return;
        }

        const currentStage = root.querySelector(STAGE_SELECTOR);
        const currentCanvas = root.querySelector(CANVAS_SELECTOR);

        if (
            pending &&
            pending.root === root &&
            pending.stage === currentStage &&
            pending.canvas === currentCanvas
        ) {
            return;
        }

        if (controller && controller.root === root && controller.stage === currentStage && controller.canvas === currentCanvas) {
            return;
        }

        const token = ++syncToken;

        if (controller) {
            controller.dispose();
            controller = null;
        }

        pending = { root, stage: currentStage, canvas: currentCanvas, token };
        document.body.classList.add("home-3d-active");

        init(root)
            .then((nextController) => {
                if (pending && pending.token === token) {
                    pending = null;
                }

                if (!nextController) {
                    // Blazor può sostituire il nodo prerenderizzato durante l'idratazione:
                    // se il DOM è cambiato, riallinea il controller al nuovo DOM.
                    if (
                        document.querySelector(HOME_SELECTOR) !== root ||
                        root.querySelector(STAGE_SELECTOR) !== currentStage ||
                        root.querySelector(CANVAS_SELECTOR) !== currentCanvas
                    ) {
                        scheduleSync();
                    }
                    return;
                }

                if (token !== syncToken) {
                    nextController.dispose();
                    return;
                }

                if (
                    document.querySelector(HOME_SELECTOR) !== root ||
                    root.querySelector(STAGE_SELECTOR) !== currentStage ||
                    root.querySelector(CANVAS_SELECTOR) !== currentCanvas
                ) {
                    nextController.dispose();
                    scheduleSync();
                    return;
                }

                controller = nextController;
            })
            .catch((error) => {
                if (pending && pending.token === token) {
                    pending = null;
                }

                if (token !== syncToken) {
                    return;
                }

                const stage = root.querySelector(STAGE_SELECTOR);
                const canvas = root.querySelector(CANVAS_SELECTOR);

                if (stage && canvas && document.querySelector(HOME_SELECTOR) === root) {
                    markFallback(root, stage, error);
                }
            });
    }

    function scheduleSync() {
        if (syncQueued) {
            return;
        }

        syncQueued = true;
        window.requestAnimationFrame(sync);
    }

    let osservazioneAvviata = false;

    function avviaOsservazione() {
        if (osservazioneAvviata) {
            return;
        }

        osservazioneAvviata = true;
        document.addEventListener("blazor:enhancedload", scheduleSync);
        window.addEventListener("pageshow", scheduleSync);
        new MutationObserver(scheduleSync).observe(document.body, { childList: true, subtree: true });
    }

    // La home chiama questa funzione da OnAfterRenderAsync, quando Blazor ha
    // già sostituito il DOM prerenderizzato con quello interattivo definitivo.
    window.asCoachHome3dSync = function () {
        avviaOsservazione();
        scheduleSync();
    };
})();

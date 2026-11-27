import vertShaderSrc from "./illumination.vert.js";
import fragShaderSrc from "./illumination.frag.js";
import floorVertShaderSrc from "./floor.vert.js";
import floorFragShaderSrc from "./floor.frag.js";
import WebGPU from "./lib/webgpu.js";
import { HalfEdgeDS } from "./lib/half-edge.js";
import { loadMesh } from "./loadMesh.js";
import { generateTableMesh } from "./marchingCubes.js";
import { FloorMesh } from "./floor.js";
import { phongUniformSize, updatePhongUniform } from "./phong.js";
import {
  createIdentityMat4,
  createLookAtMat4,
  createPerspectiveMat4,
  createScaleMat4,
  createTranslationMat4,
  multiplyMat4,
} from "./lib/utils.js";

class Mesh {
  constructor(gpu, program, coords, indices, color, transform = null) {
    this.program = program;
    this.heds = new HalfEdgeDS();
    this.heds.build(coords, indices);

    if (transform) {
      this.translate = transform.translate ?? createIdentityMat4();
      this.scale = transform.scale ?? createIdentityMat4();
    } else {
      this.computeTransform(coords);
    }

    for (const vertex of this.heds.vertices) {
      vertex.color = color;
    }
    const [positions, colors, normals, triangles] = this.heds.getVBOs();
    this.shape = gpu.createShape({
      buffers: [positions, colors, normals],
      indices: triangles,
      indexFormat: "uint32",
      vertexCount: this.heds.vertices.length,
    });
    this.material = { ambient: 1.0, diffuse: 1.0, specular: 0.12, shininess: 32 };
    this.uniform = gpu.createUniform(program, new Float32Array(phongUniformSize));
  }

  createModelMatrix() {
    return multiplyMat4(this.translate, this.scale);
  }

  draw(gpu, view, projection, lighting) {
    const model = this.createModelMatrix();

    updatePhongUniform(this.uniform.data, model, view, projection, lighting, this.material);
    gpu.writeBuffer(this.uniform.buffer, this.uniform.data);
    gpu.draw(this.program, this.shape, [this.uniform.bindGroup]);
  }

  computeTransform(coords) {
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < coords.length; i += 4) {
      for (let c = 0; c < 3; c++) {
        min[c] = Math.min(min[c], coords[i + c]);
        max[c] = Math.max(max[c], coords[i + c]);
      }
    }

    // largura do coelho = metade do diametro do topo da mesa (2.8)
    const s = 1.4 / (max[0] - min[0]);
    const cx = (min[0] + max[0]) / 2;
    const cz = (min[2] + max[2]) / 2;

    // a escala vem antes, entao a translacao usa os valores ja escalados
    this.scale = createScaleMat4(s, s, s);
    this.translate = createTranslationMat4(-s * cx, 1.6 - s * min[1], -s * cz);
  }
}

class Scene {
  constructor(gpu, bunnyData, tableData, floorTexture) {
    this.cameraTarget = [0, 1.6, 0];
    const initialOffset = [0, 1, 4.5];
    this.cameraDistance = Math.hypot(...initialOffset);
    this.cameraDirection = initialOffset.map((value) => value / this.cameraDistance);

    this.lighting = {
      ambient: [0.25, 0.25, 0.25, 0],
      lights: [
        { position: [-2, 4, 4, 1], intensity: [0.58, 0.58, 0.58, 0] },
        { position: [3, 3.5, -2, 1], intensity: [0.30, 0.30, 0.30, 0] },
      ],
    };

    // Programa para objetos com cores sólidas (Bunny e Mesa)
    this.program = gpu.createProgram(vertShaderSrc, fragShaderSrc, {
      cullMode: "back",
      buffers: [
        {
          arrayStride: 4 * 4,
          attributes: [{ shaderLocation: 0, offset: 0, format: "float32x4" }],
        },
        {
          arrayStride: 4 * 4,
          attributes: [{ shaderLocation: 1, offset: 0, format: "float32x4" }],
        },
        {
          arrayStride: 4 * 4,
          attributes: [{ shaderLocation: 2, offset: 0, format: "float32x4" }],
        },
      ],
    });

    // Programa para o chão texturizado
    this.floorProgram = gpu.createProgram(floorVertShaderSrc, floorFragShaderSrc, {
      cullMode: "back",
      buffers: [
        {
          arrayStride: 4 * 4,
          attributes: [{ shaderLocation: 0, offset: 0, format: "float32x4" }],
        },
        {
          arrayStride: 4 * 4,
          attributes: [{ shaderLocation: 1, offset: 0, format: "float32x4" }],
        },
        {
          arrayStride: 2 * 4,
          attributes: [{ shaderLocation: 2, offset: 0, format: "float32x2" }],
        },
      ],
    });

    // Sampler com repetição (wrap/repeat)
    this.floorSampler = gpu.createSampler({
      addressModeU: "repeat",
      addressModeV: "repeat",
      magFilter: "linear",
      minFilter: "linear",
    });

    // Chão plano texturizado na altura y = 0
    this.floor = new FloorMesh(
      gpu,
      this.floorProgram,
      floorTexture,
      this.floorSampler,
      24,
      24,
      10,
    );

    // Malha da Mesa implícita (cor sólida azul)
    const tableTransform = {
      translate: createIdentityMat4(),
      scale: createIdentityMat4(),
    };
    const tableMesh = new Mesh(
      gpu,
      this.program,
      tableData.coords,
      tableData.indices,
      [0.15, 0.42, 0.85, 1.0],
      tableTransform,
    );

    // Stanford Bunny (cor sólida clara)
    const bunnyMesh = new Mesh(
      gpu,
      this.program,
      bunnyData.coords,
      bunnyData.indices,
      [0.93, 0.9, 0.8, 1.0],
    );

    this.meshes = [tableMesh, bunnyMesh];
  }

  zoom(delta) {
    const distance = this.cameraDistance * Math.exp(delta * 0.001);
    this.cameraDistance = Math.min(12, Math.max(3.5, distance));
  }

  createViewMatrix() {
    const eye = this.cameraTarget.map(
      (value, axis) => value + this.cameraDirection[axis] * this.cameraDistance,
    );
    return createLookAtMat4(eye, this.cameraTarget, [0, 1, 0], true);
  }

  createProjectionMatrix(canvas) {
    const aspect = canvas.width / canvas.height;
    return createPerspectiveMat4(Math.PI / 4, aspect, 0.1, 25);
  }

  draw(gpu) {
    const view = this.createViewMatrix();
    const projection = this.createProjectionMatrix(gpu.canvas);

    // Renderiza o chão
    this.floor.draw(gpu, view, projection, this.lighting);

    // Renderiza a mesa e o bunny
    for (const mesh of this.meshes) {
      mesh.draw(gpu, view, projection, this.lighting);
    }
  }
}

class Main {
  async init() {
    this.gpu = await WebGPU.createCanvas("#glcanvas", 1024, 768, {
      clearColor: { r: 0.2, g: 0.2, b: 0.22, a: 1 },
    });

    const [bunnyData, floorTexture] = await Promise.all([
      loadMesh(new URL("./bun_zipper.ply", import.meta.url)),
      this.gpu.createTextureFromImage(
        new URL("./Tiles074_1K-JPG_Color.jpg", import.meta.url),
      ),
    ]);

    // Resolução escolhida para o Marching Cubes: 128 x 80 x 128
    // Células cúbicas perfeitas: dx = 3.2/128 = 0.025, dy = 2.0/80 = 0.025, dz = 3.2/128 = 0.025
    const tableData = generateTableMesh(128, 80, 128);

    this.scene = new Scene(this.gpu, bunnyData, tableData, floorTexture);

    this.gpu.canvas.addEventListener("wheel", (event) => {
      event.preventDefault();

      // O navegador pode informar o deslocamento em pixels, linhas ou páginas.
      const mode = event.deltaMode;
      let delta = event.deltaY;
      if (mode === WheelEvent.DOM_DELTA_LINE) {
        delta *= 16;
      } else if (mode === WheelEvent.DOM_DELTA_PAGE) {
        delta *= this.gpu.canvas.clientHeight;
      }

      this.scene.zoom(delta);
    }, { passive: false });
  }

  draw() {
    this.gpu.start();
    this.scene.draw(this.gpu);
    this.gpu.finish();
    requestAnimationFrame(this.draw.bind(this));
  }
}

try {
  const app = new Main();
  await app.init();
  app.draw();
} catch (error) {
  console.error(error);
  document.body.insertAdjacentHTML("beforeend", `<p>${error.message}</p>`);
}

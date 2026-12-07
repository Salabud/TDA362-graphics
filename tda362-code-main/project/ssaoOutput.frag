#version 420

in vec2 texCoord;
layout(binding = 0) uniform sampler2D depthTexture;
layout(binding = 1) uniform sampler2D normalTexture;
uniform mat4 projectionMatrix;
uniform mat4 inverseProjectionMatrix;

layout(location = 0) out vec4 fragmentColor;

uniform int nof_samples;
uniform float hemisphere_radius;
uniform vec3 samples[128];

const float M_PI = 3.1415926538;

vec3 homogenize(vec4 v)
{
    return vec3((1.0 / v.w) * v);
}

uvec3 pcg3d16(uvec3 v)
{
    v = v * 12829u + 47989u;

    v.x += v.y * v.z;
    v.y += v.z * v.x;
    v.z += v.x * v.y;

    v.x += v.y * v.z;
    v.y += v.z * v.x;
    v.z += v.x * v.y;

    v ^= v >> 16u;
    return v;
}

vec3 pcg3d16f(vec3 v)
{
    uvec3 uv = floatBitsToUint(v);
    uv ^= uv >> 16u;
    uvec3 m = pcg3d16(uv);

    m <<= 7u;
    m &= uvec3(0x007FFFFFu);
    m |= uvec3(0x3F800000u);

    return uintBitsToFloat(m) - vec3(1.0);
}

#define randf pcg3d16f

vec3 sampleHemisphereVolumeCosine(float idx)
{
    vec3 r = randf(vec3(gl_FragCoord.xy, idx));
    vec3 ret;
    r.x *= 2.0 * M_PI;
    r.y = sqrt(r.y);
    r.y = min(r.y, 0.99);
    r.z = max(0.1, r.z);

    ret.x = r.y * cos(r.x);
    ret.y = r.y * sin(r.x);
    ret.z = sqrt(max(0.0, 1.0 - dot(ret.xy, ret.xy)));
    return ret * r.z;
}

vec3 perpendicular(vec3 v)
{
    vec3 av = abs(v);
    if (av.x < av.y)
    {
        if (av.x < av.z) return vec3(0.0, -v.z, v.y);
        return vec3(-v.y, v.x, 0.0);
    }
    if (av.y < av.z) return vec3(-v.z, 0.0, v.x);
    return vec3(-v.y, v.x, 0.0);
}

void main()
{
    float fragmentDepth = texture(depthTexture, texCoord).r;
    if (fragmentDepth >= 1.0)
    {
        fragmentColor = vec4(1.0);
        return;
    }

    vec4 ndc = vec4(
        texCoord * 2.0 - 1.0,
        fragmentDepth * 2.0 - 1.0,
        1.0
    );

    vec3 vs_pos = homogenize(inverseProjectionMatrix * ndc);
    vec3 vs_normal = normalize(texture(normalTexture, texCoord).xyz);
    vec3 vs_tangent = normalize(perpendicular(vs_normal));
    vec3 vs_bitangent = normalize(cross(vs_normal, vs_tangent));
    mat3 tbn = mat3(vs_tangent, vs_bitangent, vs_normal);
    float theta = randf(vec3(gl_FragCoord.xy, 0.0)).x * 2.0 * M_PI;
    mat3 rotationZ = mat3(
        cos(theta),  sin(theta), 0.0,
       -sin(theta),  cos(theta), 0.0,
        0.0,         0.0,        1.0
    );

    int num_visible_samples = 0;
    int num_valid_samples = 0;
    for (int i = 0; i < nof_samples; i++) {
        // Project an hemisphere sample onto the local base
        vec3 s = tbn * rotationZ * samples[i];

        // Compute view-space position of sample
        vec3 vs_sample_position = vs_pos + s * hemisphere_radius;

        // Compute the ndc-coords of the sample
        vec4 sample_clip = projectionMatrix * vec4(vs_sample_position, 1.0);
        if (sample_clip.w <= 0.0)
            continue;
        vec3 sample_coords_ndc = sample_clip.xyz / sample_clip.w;

        // Sample the depth-buffer at a texture coord based on the ndc-coord of the sample
        vec2 sample_uv = sample_coords_ndc.xy * 0.5 + 0.5;
        if (any(lessThan(sample_uv, vec2(0.0))) ||
            any(greaterThan(sample_uv, vec2(1.0))) ||
            sample_coords_ndc.z < -1.0 || sample_coords_ndc.z > 1.0)
            continue;
        float blocker_depth = texture(depthTexture, sample_uv).r;

        // Find the view-space coord of the blocker
        vec3 vs_blocker_pos = homogenize(inverseProjectionMatrix *
            vec4(sample_coords_ndc.xy, blocker_depth * 2.0 - 1.0, 1.0));

        // If the blocker is further away than the sample position, then
        // the sample is valid and visible
        if (blocker_depth >= 1.0 || vs_blocker_pos.z < vs_sample_position.z) {
            num_visible_samples++;
            num_valid_samples++;
        }
        // Otherwise, if the sample is inside the hemisphere
        // i.e. the distance from vs_pos to the blocker is smaller than the hemisphere_radius
        // then the sample is valid, but occluded
        else if (distance(vs_pos, vs_blocker_pos) < hemisphere_radius) {
            num_valid_samples++;
        }
    }

    float visibility = 1.0;
    if (num_valid_samples > 0)
    {
        visibility = float(num_visible_samples) / float(num_valid_samples);
    }

    fragmentColor = vec4(vec3(visibility), 1.0);
}
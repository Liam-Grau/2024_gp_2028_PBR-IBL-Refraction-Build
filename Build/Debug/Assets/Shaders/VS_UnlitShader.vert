#version 460 core

layout (location = 0) in vec3 aPos;
layout (location = 1) in vec3 aNorm;
layout (location = 2) in vec2 aUV;
layout (location = 3) in vec3 aTangent;
layout (location = 4) in vec3 aBitangent;

uniform mat4 M;
uniform mat4 V;
uniform mat4 P;

uniform mat4 lightVMatrix;
uniform mat4 lightPMatrix;

out vec3 vertexNormal;
out vec2 vertexUV;
out vec3 vertexWorldPosition;
out vec4 FragPosLightSpace;

out mat3 TBN;

void main()
{
	vec4 vertexPos4 = vec4(aPos, 1.0) * M;

	// To heavy move this on the CPU
	mat3 modelVector = transpose(inverse(mat3(M)));

	vec3 T = normalize(modelVector * aTangent);
	vec3 B = normalize(modelVector * aBitangent);
	vec3 N = normalize(modelVector * aNorm);

	TBN = mat3(T, B, N);

	vertexWorldPosition = (vertexPos4).xyz / vertexPos4.w;
	vertexNormal = (vec4(aNorm, 0.0) * M).xyz;
	vertexUV = aUV;
	FragPosLightSpace = vec4(vertexWorldPosition, 1.0) * lightVMatrix * lightPMatrix;

	gl_Position = vec4(vertexWorldPosition, 1.0) * (V * P);
}